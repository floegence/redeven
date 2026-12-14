package gatewaymembership

import (
	"encoding/json"
	"maps"
	"net"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"

	flowersec "github.com/floegence/flowersec/flowersec-go/v8"
	gp "github.com/floegence/redeven/internal/runtimegateway/protocol"
)

var hostLabel = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$`)

func normalizeHost(host string) (string, bool) {
	host = strings.ToLower(strings.TrimSpace(host))
	if ip := net.ParseIP(host); ip != nil {
		return ip.String(), true
	}
	if len(host) == 0 || len(host) > 253 {
		return "", false
	}
	for _, label := range strings.Split(host, ".") {
		if !hostLabel.MatchString(label) {
			return "", false
		}
	}
	return host, true
}

func normalizeNetworkSettings(settings gp.GatewayNetworkSettings) (gp.GatewayNetworkSettings, error) {
	if len(settings.ListenAddresses) < 1 || len(settings.ListenAddresses) > 16 || len(settings.AllowedHosts) > 64 || validateStoredEndpoints(settings.Endpoints) != nil {
		return settings, ErrState
	}
	normalized := gp.GatewayNetworkSettings{Endpoints: append([]gp.GatewayEndpoint{}, settings.Endpoints...), ListenAddresses: []string{}, AllowedHosts: []string{}}
	for _, address := range settings.ListenAddresses {
		host, port, err := net.SplitHostPort(strings.TrimSpace(address))
		number, numberErr := strconv.Atoi(port)
		if err != nil || numberErr != nil || number < 0 || number > 65535 {
			return settings, ErrState
		}
		if host != "" {
			var ok bool
			host, ok = normalizeHost(host)
			if !ok {
				return settings, ErrState
			}
		}
		canonical := net.JoinHostPort(host, strconv.Itoa(number))
		if slices.Contains(normalized.ListenAddresses, canonical) {
			return settings, ErrState
		}
		normalized.ListenAddresses = append(normalized.ListenAddresses, canonical)
	}
	for _, host := range settings.AllowedHosts {
		canonical, ok := normalizeHost(host)
		if !ok || slices.Contains(normalized.AllowedHosts, canonical) {
			return settings, ErrState
		}
		normalized.AllowedHosts = append(normalized.AllowedHosts, canonical)
	}
	normalized.ForwardedOrigins = retainedForwarding(settings.ForwardedOrigins, normalized.ListenAddresses, normalized.Endpoints)
	if len(normalized.ForwardedOrigins) != len(settings.ForwardedOrigins) {
		return settings, ErrState
	}
	return normalized, nil
}

func retainedForwarding(current map[string]string, bindings []string, endpoints []gp.GatewayEndpoint) map[string]string {
	var retained map[string]string
	for _, endpoint := range endpoints {
		binding, ok := current[endpoint.Address]
		if ok && slices.Contains(bindings, binding) {
			if retained == nil {
				retained = make(map[string]string)
			}
			retained[endpoint.Address] = binding
		}
	}
	return retained
}

func (s *Store) directIngressAliases(binding string) []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	var aliases []string
	for origin, configured := range s.state.Endpoint.ForwardedOrigins {
		if configured == binding {
			aliases = append(aliases, "wss://"+strings.TrimPrefix(origin, "https://")+flowersec.WebSocketDirectPath)
		}
	}
	return aliases
}

func (s *Store) NetworkSettings() gp.GatewayNetworkSettings {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.networkSettingsLocked()
}

// NetworkVersion covers exactly the shared network draft. Member heartbeats
// and unrelated policy edits must not invalidate a network form.
func NetworkVersion(settings gp.GatewayNetworkSettings) string {
	raw, _ := json.Marshal(settings)
	return digest(raw)
}

func (s *Store) networkSettingsLocked() gp.GatewayNetworkSettings {
	return gp.GatewayNetworkSettings{ListenAddresses: append([]string{}, s.state.Endpoint.ListenAddresses...), AllowedHosts: append([]string{}, s.state.Endpoint.AllowedHosts...), Endpoints: append([]gp.GatewayEndpoint{}, s.state.AdvertisedEndpoints...), ForwardedOrigins: maps.Clone(s.state.Endpoint.ForwardedOrigins)}
}

// UpdateNetworkSettings atomically saves bindings for the next start, request
// Host admission and confirmed share endpoints without replacing member identity.
func (s *Store) UpdateNetworkSettings(settings gp.GatewayNetworkSettings) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.updateNetworkSettingsLocked(settings)
}

func (s *Store) SaveNetworkSettings(expected string, settings gp.GatewayNetworkSettings) (gp.GatewayNetworkSettings, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if expected != NetworkVersion(s.networkSettingsLocked()) {
		return gp.GatewayNetworkSettings{}, ErrConflict
	}
	if err := s.updateNetworkSettingsLocked(settings); err != nil {
		return gp.GatewayNetworkSettings{}, err
	}
	return s.networkSettingsLocked(), nil
}

func (s *Store) SaveEndpoints(expected string, endpoints []gp.GatewayEndpoint) (gp.GatewayNetworkSettings, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if expected != NetworkVersion(s.networkSettingsLocked()) {
		return gp.GatewayNetworkSettings{}, ErrConflict
	}
	if err := s.updateEndpointsLocked(endpoints); err != nil {
		return gp.GatewayNetworkSettings{}, err
	}
	return s.networkSettingsLocked(), nil
}

func (s *Store) updateNetworkSettingsLocked(settings gp.GatewayNetworkSettings) error {
	inheritForwarding := settings.ForwardedOrigins == nil
	settings, err := normalizeNetworkSettings(settings)
	if err != nil {
		return err
	}
	next := s.clone()
	if inheritForwarding {
		settings.ForwardedOrigins = retainedForwarding(next.Endpoint.ForwardedOrigins, settings.ListenAddresses, settings.Endpoints)
	}
	forwardingChanged := !maps.Equal(settings.ForwardedOrigins, next.Endpoint.ForwardedOrigins)
	endpointsChanged := !endpointsEqual(settings.Endpoints, next.AdvertisedEndpoints)
	if !endpointsChanged && !forwardingChanged && slices.Equal(settings.ListenAddresses, next.Endpoint.ListenAddresses) && slices.Equal(settings.AllowedHosts, next.Endpoint.AllowedHosts) {
		return nil
	}
	if endpointsChanged && len(settings.Endpoints) > 0 {
		next.Endpoint.URL = settings.Endpoints[0].Address
		next.Endpoint, err = renewEndpointForOrigins(next.Endpoint, endpointAddresses(settings.Endpoints))
		if err != nil {
			return err
		}
	}
	next.Endpoint.ListenAddresses = settings.ListenAddresses
	next.Endpoint.ListenAddress = settings.ListenAddresses[0]
	next.Endpoint.AllowedHosts = settings.AllowedHosts
	next.Endpoint.ForwardedOrigins = settings.ForwardedOrigins
	next.AdvertisedEndpoints = settings.Endpoints
	if endpointsChanged || forwardingChanged {
		next.Admissions = map[string]Admission{}
	}
	return s.commit(next)
}

// AllowsHost checks the original HTTP authority. Forwarded headers never
// expand it, and allowing a Host does not authorize a member or a Desktop.
func (s *Store) AllowsHost(request *http.Request) bool {
	s.mu.Lock()
	allowed := slices.Clone(s.state.Endpoint.AllowedHosts)
	s.mu.Unlock()
	if len(allowed) == 0 {
		return true
	}
	host := request.Host
	if parsed, _, err := net.SplitHostPort(host); err == nil {
		host = parsed
	}
	host = strings.Trim(host, "[]")
	canonical, ok := normalizeHost(host)
	return ok && slices.Contains(allowed, canonical)
}
