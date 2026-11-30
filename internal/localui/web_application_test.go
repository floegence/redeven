package localui

import (
	"context"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/webbinding"
)

func TestWebApplicationCarrierKeepsVerifiedAuthority(t *testing.T) {
	parent := "https://env.example.test"
	child, err := webbinding.ApplicationOrigin(parent, "pf", "one")
	if err != nil {
		t.Fatal(err)
	}
	lease := &webbinding.Lease{Binding: webbinding.Binding{Origin: parent}}
	ctx := context.WithValue(context.Background(), webEntryKey{}, lease)
	for _, tc := range []struct {
		host, origin, resource string
		want                   bool
	}{
		{child, child, "one", true},
		{parent, child, "one", false},
		{child, parent, "one", false},
		{child, child, "two", false},
	} {
		request := httptest.NewRequest("GET", tc.host+"/flowersec/v5/direct", nil).WithContext(ctx)
		request.Header.Set("Origin", tc.origin)
		request.Header.Set("X-Redeven-Web-App-ID", tc.resource)
		request.Header.Set("X-Redeven-Web-App-Origin", child)
		if bindWebApplicationCarrier(request) != tc.want || "https://"+request.Host != tc.host || request.Header.Get("Origin") != tc.origin || strings.HasSuffix(webArtifactScope(request), ":app:pf:one") != tc.want {
			t.Errorf("unexpected carrier binding for %+v", tc)
		}
	}
}

func TestWebApplicationArtifactCannotCrossParentOrSibling(t *testing.T) {
	lease := &webbinding.Lease{Context: context.Background(), Binding: webbinding.Binding{ID: "binding", Revision: 1}}
	ctx := context.WithValue(lease.Context, webEntryKey{}, lease)
	ctx = context.WithValue(ctx, webDeviceKey{}, "device")
	ctx = context.WithValue(ctx, webAdmissionKey{}, "session")
	parent := httptest.NewRequest("POST", "https://env.example.test/", nil).WithContext(ctx)
	child := parent.WithContext(context.WithValue(ctx, webApplicationKey{}, "pf:one"))
	sibling := parent.WithContext(context.WithValue(ctx, webApplicationKey{}, "pf:two"))
	scope := webArtifactScope(child)
	if webEntryScope(child) != webEntryScope(parent) {
		t.Fatal("Runtime login was duplicated for child")
	}
	if !webAuthorizationMatches(child.Context(), scope, "session") || webAuthorizationMatches(parent.Context(), scope, "session") || webAuthorizationMatches(sibling.Context(), scope, "session") {
		t.Fatal("resource artifact escaped scope")
	}
}
