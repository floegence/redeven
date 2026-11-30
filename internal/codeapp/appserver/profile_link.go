package appserver

import (
	"crypto/rand"
	"errors"
	"net/http"
	"sort"
	"sync"
	"time"

	"github.com/floegence/redeven/internal/config"
	"github.com/floegence/redeven/internal/session"
)

const preferenceLinkPath = "/_redeven_proxy/api/preference-profile"

type preferenceRequest struct {
	actor   session.Meta
	key     string
	expires time.Time
}

func (request preferenceRequest) label() string {
	if request.actor.LocalAppSession {
		return "login:" + request.key[:12]
	}
	return request.actor.CloudSession.Issuer + " · " + request.actor.UserPublicID
}

type preferenceLinkService struct {
	mu      sync.RWMutex
	pending map[string]preferenceRequest
}

type preferenceLinkView struct {
	ID       string `json:"id"`
	Label    string `json:"label"`
	Revision string `json:"revision"`
}

type preferenceProfileState struct {
	Host     bool                 `json:"host"`
	Eligible bool                 `json:"eligible"`
	Linked   bool                 `json:"linked"`
	Links    []preferenceLinkView `json:"links,omitempty"`
	Code     string               `json:"code,omitempty"`
	Expires  int64                `json:"expires_at_unix_ms,omitempty"`
	Member   string               `json:"member,omitempty"`
}

const preferenceRevisionHeader = "X-Redeven-Preference-Link"

func (g *Server) preferenceOwner(w http.ResponseWriter, r *http.Request, meta *session.Meta) (session.PersonalDataOwner, bool) {
	actor := meta.PersonalOwner()
	if !meta.LocalAppSession && meta.CloudSession == nil || meta.NativePersonalProfile || meta.LocalHostAccess != "" {
		return actor, true
	}
	cfg, err := g.loadConfigLocked()
	if err != nil {
		writeJSON(w, 503, apiResp{OK: false, Error: "preference profiles unavailable"})
		return session.PersonalDataOwner{}, false
	}
	owner, revision := cfg.PreferenceProfile(meta)
	if revision != "" {
		w.Header().Set(preferenceRevisionHeader, revision)
	}
	if r.Method != http.MethodGet && revision != r.Header.Get(preferenceRevisionHeader) {
		writeJSON(w, 409, apiResp{OK: false, Error: "preference profile changed; refresh before editing"})
		return session.PersonalDataOwner{}, false
	}
	return owner, true
}

func (g *Server) handlePreferenceLink(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	meta, ok := g.requirePermission(w, r, requiredPermissionRead)
	if !ok {
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodPost {
		w.Header().Set("Allow", "GET, POST")
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	var request struct {
		Action   string `json:"action"`
		Code     string `json:"code"`
		ID       string `json:"id"`
		Revision string `json:"revision"`
	}
	if r.URL.RawQuery != "" || r.Method == http.MethodPost && (r.Header.Get("Content-Type") != "application/json" || decodeStrictJSON(http.MaxBytesReader(w, r.Body, 2048), &request) != nil) {
		writeJSON(w, 400, apiResp{OK: false, Error: "invalid preference profile request"})
		return
	}
	g.profileLinks.mu.Lock()
	defer g.profileLinks.mu.Unlock()
	cfg, err := g.loadConfigLocked()
	if err != nil {
		writeJSON(w, 503, apiResp{OK: false, Error: "preference profiles unavailable"})
		return
	}
	key, eligible := cfg.ProfileLinkKey(meta)
	route, local := localUIRouteFromRequest(r)
	host := local && route.privateWindowTransport && meta.LocalAppSession && meta.CanAdmin && meta.LocalHostAccess != "" && cfg.LocalEnvironmentPublicID != ""
	owner := meta.PersonalOwner()
	_, linked := cfg.ProfileLinks[key]
	state := preferenceProfileState{Host: host, Eligible: eligible, Linked: eligible && linked}
	if r.Method == http.MethodGet {
		if host {
			for id, link := range cfg.ProfileLinks {
				if link.Owner == owner {
					state.Links = append(state.Links, preferenceLinkView{id, link.Label, link.Revision})
				}
			}
			sort.Slice(state.Links, func(first, second int) bool { return state.Links[first].ID < state.Links[second].ID })
		}
		writeJSON(w, 200, apiResp{OK: true, Data: state})
		return
	}
	pending := g.profileLinks.pending
	if pending == nil {
		pending = make(map[string]preferenceRequest)
		g.profileLinks.pending = pending
	}
	now := time.Now()
	for code, candidate := range pending {
		if !candidate.expires.After(now) {
			delete(pending, code)
		}
	}
	denied := errors.New("preference link unavailable")
	switch {
	case request.Action == "request" && eligible && !linked && request.ID == "" && request.Code == "":
		for code, candidate := range pending {
			if candidate.key == key {
				delete(pending, code)
			}
		}
		if len(pending) >= 64 {
			writeJSON(w, 429, apiResp{OK: false, Error: "too many pending profile requests"})
			return
		}
		code := rand.Text()
		expires := now.Add(5 * time.Minute)
		pending[code] = preferenceRequest{*meta, key, expires}
		state.Code, state.Expires = code, expires.UnixMilli()
	case request.Action == "review" && host:
		candidate, found := pending[request.Code]
		if !found {
			err = denied
			break
		}
		if currentKey, live := cfg.ProfileLinkKey(&candidate.actor); !live || currentKey != candidate.key {
			err = denied
			break
		}
		state.Member = candidate.label()
		state.Expires = candidate.expires.UnixMilli()
	case request.Action == "approve" && host && request.ID == "":
		candidate, found := pending[request.Code]
		if !found {
			err = denied
			break
		}
		_, err = g.updateConfigLocked(func(current *config.Config) error {
			currentKey, live := current.ProfileLinkKey(&candidate.actor)
			if !live || currentKey != candidate.key || !candidate.expires.After(time.Now()) || len(current.ProfileLinks) >= 64 {
				return denied
			}
			if _, exists := current.ProfileLinks[currentKey]; exists {
				return denied
			}
			if current.ProfileLinks == nil {
				current.ProfileLinks = make(map[string]config.ProfileLink)
			}
			current.ProfileLinks[currentKey] = config.ProfileLink{Owner: owner, Label: candidate.label(), Revision: rand.Text()}
			return nil
		})
		if err == nil {
			delete(pending, request.Code)
		}
	case request.Action == "unlink" && request.Code == "" && (host && request.ID != "" || eligible && request.ID == ""):
		_, err = g.updateConfigLocked(func(current *config.Config) error {
			id := request.ID
			if !host {
				var live bool
				id, live = current.ProfileLinkKey(meta)
				if !live {
					return denied
				}
			}
			link, found := current.ProfileLinks[id]
			if !found || host && (link.Owner != owner || request.Revision != link.Revision) {
				return denied
			}
			delete(current.ProfileLinks, id)
			return nil
		})
		state.Linked = false
	default:
		err = denied
	}
	if errors.Is(err, denied) {
		writeJSON(w, 403, apiResp{OK: false, Error: denied.Error()})
		return
	}
	if err != nil {
		writeJSON(w, 503, apiResp{OK: false, Error: "refresh preference profiles to check the outcome"})
		return
	}
	writeJSON(w, 200, apiResp{OK: true, Data: state})
}
