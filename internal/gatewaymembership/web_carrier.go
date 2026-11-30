package gatewaymembership

import (
	"crypto"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/hex"
	"net"
	"net/url"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/webbinding"
)

func WebCarrierServerName(service, origin string) string {
	digest := sha256.Sum256([]byte(origin))
	return "web-" + hex.EncodeToString(digest[:20]) + "." + strings.TrimPrefix(service, "https://")
}

func webCarrierCertificate(pair tls.Certificate, service, name, origin string, now time.Time) (*tls.Certificate, error) {
	if webbinding.ValidateOrigin(origin) != nil || name != WebCarrierServerName(service, origin) || len(pair.Certificate) != 1 {
		return nil, ErrDenied
	}
	parent, err := x509.ParseCertificate(pair.Certificate[0])
	if err != nil || !parent.IsCA || now.Before(parent.NotBefore) || !now.Before(parent.NotAfter) || parent.VerifyHostname(strings.TrimPrefix(service, "https://")) != nil {
		return nil, ErrInvalidProof
	}
	signer, ok := pair.PrivateKey.(crypto.Signer)
	if !ok {
		return nil, ErrInvalidProof
	}
	serial, err := serialNumber()
	if err != nil {
		return nil, err
	}
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		return nil, err
	}
	expires := now.Add(5 * time.Minute)
	if expires.After(parent.NotAfter) {
		expires = parent.NotAfter
	}
	leaf := &x509.Certificate{SerialNumber: serial, NotBefore: now, NotAfter: expires, DNSNames: []string{name}, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageDigitalSignature, ExtKeyUsage: []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth}}
	parsed, _ := url.Parse(origin)
	if ip := net.ParseIP(parsed.Hostname()); ip != nil {
		leaf.IPAddresses = []net.IP{ip}
	} else {
		leaf.DNSNames = append(leaf.DNSNames, parsed.Hostname())
	}
	der, err := x509.CreateCertificate(rand.Reader, leaf, parent, &key.PublicKey, signer)
	if err != nil {
		return nil, err
	}
	return &tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key}, nil
}
