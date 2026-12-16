package sshfixture

import (
	"crypto/ed25519"
	"crypto/rand"
	"errors"
	"net"
	"sync/atomic"
	"time"

	"golang.org/x/crypto/ssh"
)

type Server struct {
	Port        int
	Fingerprint string
	Logins      atomic.Int32
	ClientKey   ed25519.PrivateKey
	listener    net.Listener
	done        chan struct{}
}

func Start(secret string) (*Server, error) {
	_, hostKey, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	signer, err := ssh.NewSignerFromKey(hostKey)
	if err != nil {
		return nil, err
	}
	public, clientKey, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	identity, err := ssh.NewPublicKey(public)
	if err != nil {
		return nil, err
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	fixture := &Server{Port: listener.Addr().(*net.TCPAddr).Port, Fingerprint: ssh.FingerprintSHA256(signer.PublicKey()), ClientKey: clientKey, listener: listener, done: make(chan struct{})}
	server := &ssh.ServerConfig{PasswordCallback: func(meta ssh.ConnMetadata, password []byte) (*ssh.Permissions, error) {
		fixture.Logins.Add(1)
		if meta.User() != "fixture" || string(password) != secret {
			return nil, errors.New("fixture login rejected")
		}
		return nil, nil
	}, PublicKeyCallback: func(meta ssh.ConnMetadata, pub ssh.PublicKey) (*ssh.Permissions, error) {
		if meta.User() != "fixture" || ssh.FingerprintSHA256(pub) != ssh.FingerprintSHA256(identity) {
			return nil, errors.New("fixture key rejected")
		}
		return nil, nil
	}}
	server.AddHostKey(signer)
	go func() {
		defer close(fixture.done)
		for {
			conn, err := listener.Accept()
			if err != nil {
				return
			}
			conn.SetDeadline(time.Now().Add(5 * time.Second))
			client, _, _, err := ssh.NewServerConn(conn, server)
			if err == nil {
				client.Close()
			}
			conn.Close()
		}
	}()
	return fixture, nil
}

func (fixture *Server) Close() { fixture.listener.Close(); <-fixture.done }
