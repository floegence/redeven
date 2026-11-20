package session

import (
	"context"
	"testing"
	"testing/synctest"
)

func TestLocalActivationWait(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		activation := NewLocalActivation()
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		canceled := make(chan bool, 1)
		live := make(chan bool, 1)
		go func() { canceled <- activation.Wait(ctx) }()
		go func() { live <- activation.Wait(t.Context()) }()
		synctest.Wait()
		select {
		case <-canceled:
			t.Fatal("request did not wait for activation")
		case <-live:
			t.Fatal("request did not wait for activation")
		default:
		}
		cancel()
		if <-canceled {
			t.Fatal("canceled request was admitted")
		}
		activation.Settle(true)
		if !<-live || activation.Wait(ctx) {
			t.Fatal("successful activation must release only live requests")
		}
	})
}
