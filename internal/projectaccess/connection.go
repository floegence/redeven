package projectaccess

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"database/sql"
	"database/sql/driver"
	"errors"
	"io"
	"log"
	"net"
	"net/netip"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/go-sql-driver/mysql"
	"github.com/lib/pq"
	"github.com/redis/go-redis/v9"
	"golang.org/x/crypto/ssh"
)

var (
	ErrInput       = errors.New("invalid connection settings")
	ErrIdentity    = errors.New("connection identity rejected")
	ErrConnect     = errors.New("connection unavailable")
	ErrCertificate = errors.New("server identity unverified")
	ErrHostKey     = errors.New("host key confirmation required")
	ErrKey         = errors.New("invalid key material")
	hostPattern    = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9.-]{0,252}$`)
)

type Config struct {
	Driver       string `json:"driver"`
	Host         string `json:"host,omitempty"`
	Port         int    `json:"port,omitempty"`
	User         string `json:"user,omitempty"`
	Database     string `json:"database,omitempty"`
	Secret       string `json:"secret"`
	Token        string `json:"token,omitempty"`
	Tenant       string `json:"tenant,omitempty"`
	Subscription string `json:"subscription,omitempty"`
	Key          bool   `json:"key,omitempty"`
	Fingerprint  string `json:"fingerprint,omitempty"`
	LocalPlain   bool   `json:"local_plain,omitempty"`
}

type Verification struct {
	Kind        string
	Provider    string
	Target      string
	Fingerprint string
}

func (cfg Config) Verify(ctx context.Context) (Verification, error) {
	var result Verification
	challenge := cfg.Driver == "ssh" && cfg.Fingerprint == ""
	if !challenge && cfg.Secret == "" || len(cfg.Secret) > 64<<10 || len(cfg.Token) > 8192 || len(cfg.User) > 256 || len(cfg.Database) > 256 || strings.IndexFunc(cfg.User+cfg.Host+cfg.Database+cfg.Tenant+cfg.Subscription, unicode.IsControl) >= 0 || strings.ContainsRune(cfg.Secret, 0) {
		return result, ErrInput
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	switch cfg.Driver {
	case "ssh", "postgres", "mysql", "redis":
		if cfg.Tenant != "" || cfg.Subscription != "" || cfg.Driver == "ssh" && (cfg.Database != "" || !cfg.Key && cfg.Token != "" || len(cfg.Fingerprint) > 80) {
			return result, ErrInput
		}
		ip, err := netip.ParseAddr(cfg.Host)
		if (err != nil && !hostPattern.MatchString(cfg.Host)) || ip.Zone() != "" || cfg.Port < 1 || cfg.Port > 65535 || cfg.Driver != "redis" && strings.TrimSpace(cfg.User) == "" || cfg.LocalPlain && (!ip.IsLoopback() || cfg.Driver == "ssh") {
			return result, ErrInput
		}
		address := net.JoinHostPort(cfg.Host, strconv.Itoa(cfg.Port))
		if cfg.Driver == "ssh" {
			return cfg.verifySSH(ctx, address)
		}
		if cfg.Key || cfg.Token != "" || cfg.Fingerprint != "" {
			return result, ErrInput
		}
		return cfg.verifyDatabase(ctx, address)
	default:
		if cfg.Host != "" || cfg.Port != 0 || cfg.LocalPlain || cfg.Key || cfg.Database != "" || cfg.Fingerprint != "" {
			return result, ErrInput
		}
		return cfg.verifyCloud(ctx, cloudClient)
	}
}

func (cfg Config) verifySSH(ctx context.Context, address string) (Verification, error) {
	result := Verification{Kind: "server", Provider: "SSH", Target: cfg.User + "@" + address}
	auth := ssh.Password(cfg.Secret)
	if cfg.Key && cfg.Fingerprint != "" {
		var signer ssh.Signer
		var err error
		if cfg.Token != "" {
			signer, err = ssh.ParsePrivateKeyWithPassphrase([]byte(cfg.Secret), []byte(cfg.Token))
		} else {
			signer, err = ssh.ParsePrivateKey([]byte(cfg.Secret))
		}
		if err != nil {
			return result, ErrKey
		}
		auth = ssh.PublicKeys(signer)
	}
	conn, err := (&net.Dialer{}).DialContext(ctx, "tcp", address)
	if err != nil {
		return result, ErrConnect
	}
	defer conn.Close()
	stop := context.AfterFunc(ctx, func() { _ = conn.Close() })
	defer stop()
	deadline, _ := ctx.Deadline()
	if conn.SetDeadline(deadline) != nil {
		return result, ErrConnect
	}
	client, channels, requests, err := ssh.NewClientConn(conn, address, &ssh.ClientConfig{User: cfg.User, Auth: []ssh.AuthMethod{auth}, HostKeyCallback: func(_ string, _ net.Addr, key ssh.PublicKey) error {
		result.Fingerprint = ssh.FingerprintSHA256(key)
		if cfg.Fingerprint == "" {
			return ErrHostKey
		}
		if cfg.Fingerprint != result.Fingerprint {
			return ErrCertificate
		}
		return nil
	}})
	if err != nil {
		if result.Fingerprint == "" {
			return result, ErrConnect
		}
		if cfg.Fingerprint == "" {
			return result, ErrHostKey
		}
		if result.Fingerprint != cfg.Fingerprint {
			return result, ErrCertificate
		}
		return result, ErrIdentity
	}
	defer ssh.NewClient(client, channels, requests).Close()
	return result, nil
}

func (cfg Config) verifyDatabase(ctx context.Context, address string) (Verification, error) {
	result := Verification{Kind: "database", Target: address}
	var secure *tls.Config
	if !cfg.LocalPlain {
		secure = &tls.Config{ServerName: cfg.Host, MinVersion: tls.VersionTLS12}
	}
	var connector driver.Connector
	var err error
	const timeout = 6 * time.Second
	switch cfg.Driver {
	case "postgres":
		result.Provider = "PostgreSQL"
		options := pq.Config{Host: cfg.Host, Port: uint16(cfg.Port), User: cfg.User, Password: cfg.Secret, Database: cfg.Database, ConnectTimeout: timeout, SSLMode: pq.SSLModeVerifyFull, SSLRootCert: "system", Passfile: os.DevNull, SSLSNI: true, SSLMinProtocolVersion: pq.SSLProtocolVersionTLS12, SSLCert: filepath.Join(os.DevNull, "no-client-certificate"), TargetSessionAttrs: pq.TargetSessionAttrsAny}
		if cfg.LocalPlain {
			options.SSLMode = pq.SSLModeDisable
			options.SSLRootCert = ""
		}
		connector, err = pq.NewConnectorConfig(options)
	case "mysql":
		result.Provider = "MySQL"
		options := mysql.NewConfig()
		options.Net, options.Addr, options.User, options.Passwd, options.DBName = "tcp", address, cfg.User, cfg.Secret, cfg.Database
		options.TLS = secure
		options.Timeout, options.ReadTimeout, options.WriteTimeout = timeout, timeout, timeout
		options.Logger = log.New(io.Discard, "", 0)
		connector, err = mysql.NewConnector(options)
	case "redis":
		result.Provider = "Redis"
		index, parseErr := strconv.Atoi(cfg.Database)
		if cfg.Database != "" && (parseErr != nil || index < 0 || index > 65535) {
			return result, ErrInput
		}
		client := redis.NewClient(&redis.Options{Addr: address, Username: cfg.User, Password: cfg.Secret, DB: index, TLSConfig: secure, Protocol: 2, DisableIdentity: true, PoolSize: 1, MaxRetries: -1, DialerRetries: 1, DialTimeout: timeout, ReadTimeout: timeout, WriteTimeout: timeout, ContextTimeoutEnabled: true})
		defer client.Close()
		var reply string
		reply, err = client.Ping(ctx).Result()
		if err == nil && reply != "PONG" {
			return result, ErrConnect
		}
	}
	if cfg.Database != "" {
		result.Target += "/" + cfg.Database
	}
	if connector != nil && err == nil {
		db := sql.OpenDB(connector)
		defer db.Close()
		var one int
		err = db.QueryRowContext(ctx, "SELECT 1").Scan(&one)
		if err == nil && one != 1 {
			return result, ErrConnect
		}
	}
	if err != nil {
		var cert *tls.CertificateVerificationError
		var unknown x509.UnknownAuthorityError
		if errors.As(err, &cert) || errors.As(err, &unknown) {
			return result, ErrCertificate
		}
		var pg *pq.Error
		var my *mysql.MySQLError
		if errors.As(err, &pg) && strings.HasPrefix(string(pg.Code), "28") || errors.As(err, &my) && my.Number == 1045 || redis.HasErrorPrefix(err, "WRONGPASS") {
			return result, ErrIdentity
		}
		return result, ErrConnect
	}
	return result, nil
}
