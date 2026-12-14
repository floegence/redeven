package localui

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/floegence/redeven/internal/accessgate"
	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/gatewayservice"
	gp "github.com/floegence/redeven/internal/runtimegateway/protocol"
	"github.com/floegence/redeven/internal/testutil/gatewayfixture"
)

func TestRuntimePairsWithTwoGatewaysAndRemovesOnlySelectedMember(t *testing.T) {
	t.Run("selected removal", func(t *testing.T) { exerciseGatewayMembership(t, false, false) })
	t.Run("superseded invitation and replacement", func(t *testing.T) { exerciseGatewayMembership(t, true, false) })
	t.Run("replacement pending at restart", func(t *testing.T) { exerciseGatewayMembership(t, true, true) })
}

func exerciseGatewayMembership(t *testing.T, replace, restartBeforeDelivery bool) {
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	hostToken := strings.Repeat("a", 43)
	var deliveries []gp.InvitationCodeDelivery
	var gateways []http.Handler
	issue := func(gateway http.Handler) gp.InvitationCodeDelivery {
		t.Helper()
		request := httptest.NewRequest(http.MethodPost, "http://localhost/gateway/v6/invitation-codes", strings.NewReader(`{"protocol_version":"redeven-gateway-v6"}`))
		request.RemoteAddr = "127.0.0.1:1234"
		request.Header.Set(gatewayservice.HostAdminHeader, hostToken)
		response := httptest.NewRecorder()
		gateway.ServeHTTP(response, request)
		var result struct {
			Data gp.InvitationCodeDelivery `json:"data"`
		}
		if response.Code != 200 || json.Unmarshal(response.Body.Bytes(), &result) != nil {
			t.Fatal("invitation unavailable", response.Code)
		}
		return result.Data
	}
	for range 2 {
		reservation, err := net.Listen("tcp4", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		address := reservation.Addr().String()
		_ = reservation.Close()
		gateway, err := gatewayservice.New(gatewayservice.Options{StateRoot: filepath.Join(t.TempDir(), "gateway"), HostAdminToken: hostToken, PublicURL: "https://" + address, PublicListen: address})
		if err != nil {
			t.Fatal(err)
		}
		server, listeners, err := gateway.Start(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer server.Close()
		gateways = append(gateways, gatewayfixture.HostHandler(t, listeners[0].Addr().String()))
		deliveries = append(deliveries, issue(gateways[len(gateways)-1]))

	}
	gate := accessgate.New(accessgate.Options{Password: "secret"})
	defer gate.Close()
	runtime := newTestServer(t, gate)
	runtime.a = newRuntimeHealthTestAgent(t, runtime.configPath, gate)
	runtime.appServer = runtime.a.CodeAppServer()
	defer runtime.Close()
	if err := runtime.StartGatewayOnly(ctx); err != nil {
		t.Fatal(err)
	}
	waitFor := func(predicate func() bool) {
		t.Helper()
		deadline := time.Now().Add(15 * time.Second)
		for time.Now().Before(deadline) {
			if predicate() {
				return
			}
			time.Sleep(20 * time.Millisecond)
		}
		t.Fatal("Gateway connections did not settle")
	}
	if replace {
		old, err := runtime.a.PreviewGateway(ctx, deliveries[0].ShareAddress, deliveries[0].Code, "join")
		if err != nil {
			t.Fatal(err)
		}
		deliveries[0] = issue(gateways[0])
		if err := runtime.a.ConfirmGatewayPreview(old.PreviewID, "join"); err != nil {
			t.Fatal(err)
		}
		waitFor(func() bool {
			items := runtime.a.GatewayAttachmentStatus().Attachments
			return len(items) == 1 && items[0].InvitationID == old.InvitationID && items[0].Phase == "reauthorization_required"
		})
		failed := runtime.a.GatewayAttachmentStatus().Attachments[0]
		if runtime.a.UnpairSelectedGateway(failed.GatewayID, "other", false, true) == nil {
			t.Fatal("stale cancellation accepted")
		}
		if err := runtime.a.UnpairSelectedGateway(failed.GatewayID, failed.AttachmentID, false, true); err != nil {
			t.Fatal(err)
		}
		waitFor(func() bool { return len(runtime.a.GatewayAttachmentStatus().Attachments) == 0 })
	}
	for i, delivery := range deliveries {
		purpose := "join"
		if replace && i == 1 {
			purpose = "replace"
		}
		preview, err := runtime.a.PreviewGateway(ctx, delivery.ShareAddress, delivery.Code, purpose)
		if err != nil {
			t.Fatal(err)
		}
		if purpose == "replace" && restartBeforeDelivery {
			runtime.a.CloseGatewayAttachment()
		}
		if err := runtime.a.ConfirmGatewayPreview(preview.PreviewID, purpose); err != nil {
			t.Fatal(err)
		}
		if purpose == "replace" && restartBeforeDelivery {
			pending, err := config.Load(runtime.configPath)
			if err != nil || len(pending.GatewayRemovalOutbox) != 1 || runtime.a.GatewayAttachmentStatus().PendingRemovals != 1 {
				t.Fatal("pending removal was not visible and durable before startup", err)
			}
			if err := runtime.a.StartGatewayAttachment(ctx, runtime.gatewayMemberApplication); err != nil {
				t.Fatal(err)
			}
		}
		waitFor(func() bool {
			for _, item := range runtime.a.GatewayAttachmentStatus().Attachments {
				if item.InvitationID == preview.InvitationID && item.Phase == "joined" {
					return true
				}
			}
			return false
		})
	}
	if !replace {
		waitFor(func() bool {
			members := runtime.a.GatewayAttachmentStatus().Attachments
			return len(members) == 2 && members[0].Phase == "joined" && members[1].Phase == "joined"
		})
		saved, err := config.Load(runtime.configPath)
		if err != nil {
			t.Fatal(err)
		}
		if len(saved.Gateways) != 2 || saved.CloudGateway() != nil {
			t.Fatal("pairing changed Cloud ownership")
		}
		runtime.a.CloseGatewayAttachment()
		if err := runtime.a.StartGatewayAttachment(ctx, runtime.gatewayMemberApplication); err != nil {
			t.Fatal(err)
		}
		waitFor(func() bool {
			members := runtime.a.GatewayAttachmentStatus().Attachments
			return len(members) == 2 && members[0].Phase == "joined" && members[1].Phase == "joined"
		})
		if err := runtime.a.LeaveGateway(deliveries[0].GatewayID); err != nil {
			t.Fatal(err)
		}
		waitFor(func() bool {
			members := runtime.a.GatewayAttachmentStatus().Attachments
			return len(members) == 1 && members[0].GatewayID == deliveries[1].GatewayID && members[0].Phase == "joined"
		})
	} else {
		runtime.a.CloseGatewayAttachment()
		if err := runtime.a.StartGatewayAttachment(ctx, runtime.gatewayMemberApplication); err != nil {
			t.Fatal(err)
		}
		waitFor(func() bool {
			status := runtime.a.GatewayAttachmentStatus()
			return len(status.Attachments) == 1 && status.Attachments[0].Phase == "joined" && status.PendingRemovals == 0
		})
	}
	saved, err := config.Load(runtime.configPath)
	if err != nil {
		t.Fatal(err)
	}
	if len(saved.GatewayRemovalOutbox) != 0 || len(saved.Gateways) != 1 || saved.Gateways[0].GatewayID != deliveries[1].GatewayID {
		t.Fatal("selected removal lost the other member")
	}
	for index, gateway := range gateways {
		request := httptest.NewRequest(http.MethodPost, "http://localhost/gateway/v6/catalog", strings.NewReader(`{"protocol_version":"redeven-gateway-v6"}`))
		request.RemoteAddr = "127.0.0.1:1234"
		request.Header.Set(gatewayservice.HostAdminHeader, hostToken)
		response := httptest.NewRecorder()
		gateway.ServeHTTP(response, request)
		if response.Code != 200 {
			t.Fatal("catalog unavailable", index, response.Code)
		}
		var catalog struct {
			Data struct {
				Members []struct {
					State     string `json:"state"`
					Connected bool   `json:"connected"`
				} `json:"attachments"`
			} `json:"data"`
		}
		if json.Unmarshal(response.Body.Bytes(), &catalog) != nil {
			t.Fatal("catalog response malformed")
		}
		if index == 0 && len(catalog.Data.Members) != 0 || index == 1 && (len(catalog.Data.Members) != 1 || !catalog.Data.Members[0].Connected || catalog.Data.Members[0].State != "active") {
			t.Fatal("Gateway removal affected another pairing")
		}
	}
}
