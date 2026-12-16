package main

import (
	"fmt"
	"os"
	"os/signal"
	"strings"
	"syscall"

	"github.com/floegence/redeven/internal/projectaccess/testdata/sshfixture"
)

func main() {
	data, err := os.ReadFile("password")
	if err != nil {
		panic(err)
	}
	fixture, err := sshfixture.Start(strings.TrimSpace(string(data)))
	if err != nil {
		panic(err)
	}
	defer fixture.Close()
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGTERM, os.Interrupt)
	fmt.Printf("%d %s\n", fixture.Port, fixture.Fingerprint)
	<-stop
}
