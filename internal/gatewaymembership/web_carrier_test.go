package gatewaymembership

import (
	"crypto/tls"
	"crypto/x509"
	"testing"
	"time"
)

func TestWebCarrierCertificatesBindOnlyIssuedOrigin(t *testing.T) {
	service, privateKey, err := NewServiceCertificate("web-fixture")
	if err != nil {
		t.Fatal(err)
	}
	pair, err := tls.X509KeyPair([]byte(service.CertificatePEM), []byte(privateKey))
	if err != nil {
		t.Fatal(err)
	}
	roots := x509.NewCertPool()
	roots.AppendCertsFromPEM([]byte(service.CertificatePEM))
	now := time.Now()
	for _, test := range []struct{ origin, host string }{{"https://env.example.test:8443", "env.example.test"}, {"https://127.0.0.1:4433", "127.0.0.1"}} {
		name := WebCarrierServerName(service.Origin, test.origin)
		issued, err := webCarrierCertificate(pair, service.Origin, name, test.origin, now)
		if err != nil {
			t.Fatal(err)
		}
		leaf, err := x509.ParseCertificate(issued.Certificate[0])
		if err != nil {
			t.Fatal(err)
		}
		for _, host := range []string{test.host, name} {
			if _, err := leaf.Verify(x509.VerifyOptions{Roots: roots, DNSName: host, CurrentTime: now}); err != nil {
				t.Fatal(err)
			}
		}
		if leaf.IsCA || leaf.KeyUsage&x509.KeyUsageCertSign != 0 || leaf.VerifyHostname("other.example.test") == nil || leaf.NotAfter.After(now.Add(5*time.Minute)) {
			t.Fatal("carrier certificate exceeded its scope")
		}
		if _, err := webCarrierCertificate(pair, service.Origin, name, "https://other.example.test", now); err == nil {
			t.Fatal("selector accepted a different authority")
		}
	}
}
