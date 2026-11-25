package appserver

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"net/http"
	"slices"

	"github.com/floegence/redeven/internal/ai"
	"github.com/floegence/redeven/internal/config"
)

type modelFileCommand struct {
	Action   string  `json:"action"`
	Provider string  `json:"provider,omitempty"`
	FileText *string `json:"file_text,omitempty"`
	config.ModelChange
}

func (g *Server) OwnerModelFile(ctx context.Context, body io.Reader) (any, int, error) {
	if g.aiProvider == nil {
		return nil, 503, ErrAIServiceUnavailable
	}
	svc, _, _, release, err := g.aiProvider.AcquireAIService(ctx)
	if release != nil {
		defer release()
	}
	if err != nil || svc == nil {
		return nil, 503, ErrAIServiceUnavailable
	}
	return g.modelFileRequest(svc, body, true)
}

func (g *Server) modelFileRequest(svc *ai.Service, body io.Reader, localAccounts bool) (any, int, error) {
	var request modelFileCommand
	const commandLimit = config.ModelFileLimit*6 + 8192
	raw, err := io.ReadAll(io.LimitReader(body, commandLimit+1))
	if err != nil || len(raw) > commandLimit {
		return nil, 400, errors.New("model command exceeds size limit")
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if dec.Decode(&request) != nil || dec.Decode(new(any)) != io.EOF {
		return nil, 400, errors.New("invalid model profile command")
	}
	if request.FileText != nil {
		if len(request.File) != 0 || len(*request.FileText) > config.ModelFileLimit || !json.Valid([]byte(*request.FileText)) {
			return nil, 400, errors.New("invalid model file")
		}
		request.File = json.RawMessage(*request.FileText)
	}
	g.modelWriteMu.Lock()
	defer g.modelWriteMu.Unlock()
	cfg, err := g.loadConfigLocked()
	if err != nil {
		return nil, 503, errors.New("configuration unavailable")
	}
	if request.Action == "export" {
		file, err := cfg.AI.ExportModels(request.Provider)
		if err != nil {
			return nil, 400, err
		}
		return file, 200, nil
	}
	if request.Action != "diff" && request.Action != "apply" {
		return nil, 400, errors.New("invalid model profile action")
	}
	request.Target = cfg.LocalEnvironmentPublicID
	if request.Action == "apply" && request.Revision == "" {
		return nil, 409, config.ErrModelRevision
	}
	planned, _, err := request.Plan(cfg.AI)
	if errors.Is(err, config.ErrModelRevision) {
		return nil, 409, err
	}
	if err != nil {
		return nil, 400, err
	}
	if !localAccounts && !preservesChatGPTBindings(cfg.AI, planned.ModelProfile()) {
		return nil, 403, errChatGPTLocalOnly
	}
	for _, provider := range planned.Providers {
		if !provider.IsEnabled() || provider.EffectiveAuthMethod() != config.AIAuthChatGPT {
			continue
		}
		retained := slices.ContainsFunc(cfg.AI.ModelProfile().Providers, func(p config.AIProvider) bool {
			return p.ID == provider.ID && p.IsEnabled() && p.AccountID == provider.AccountID
		})
		if !retained {
			if !localAccounts || g.secrets == nil {
				return nil, 403, errChatGPTLocalOnly
			}
			account, found, err := g.secrets.ChatGPTAccount(provider.AccountID)
			if err != nil || !found || !account.PlanEnabled() {
				return nil, 403, errors.New("local ChatGPT plan permission required")
			}
		}
	}
	var persist func(*config.AIConfig) error
	if request.Action == "apply" {
		persist = func(next *config.AIConfig) error {
			_, err := g.updateConfigLocked(func(current *config.Config) error {
				if _, _, err := request.Plan(current.AI); err != nil {
					return err
				}
				known := current.AI.ModelProfile().Providers
				if current.AI != nil && current.AI.PreviousModels != nil {
					known = append(slices.Clone(known), current.AI.PreviousModels.Providers...)
				}
				if err := g.retainModelBindings(known, next); err != nil {
					return err
				}
				current.AI = next
				return nil
			})
			return err
		}
	}
	result, err := svc.ChangeModelFile(request.ModelChange, persist)
	if errors.Is(err, config.ErrModelRevision) {
		return nil, 409, err
	}
	if err != nil {
		return nil, 400, err
	}
	if persist != nil && result.Changed {
		return result, http.StatusCreated, nil
	}
	return result, 200, nil
}

func (g *Server) retainModelBindings(known []config.AIProvider, next *config.AIConfig) error {
	if g.secrets == nil {
		return errors.New("credential store unavailable")
	}
	retired := maps.Clone(next.RetiredModelBindings)
	active := map[string]bool{}
	for _, provider := range next.Providers {
		active[provider.ID] = true
		if retired[provider.ID] == "" && !slices.ContainsFunc(known, func(old config.AIProvider) bool { return old.ID == provider.ID }) {
			found, err := g.hasModelCredential(provider.ID)
			if err != nil || found {
				return errors.New("unbound credential slot; choose a new provider ID")
			}
		}
		delete(retired, provider.ID)
	}
	if next.PreviousModels != nil {
		for _, provider := range next.PreviousModels.Providers {
			active[provider.ID] = true
		}
	}
	for _, provider := range known {
		if active[provider.ID] {
			continue
		}
		found, err := g.hasModelCredential(provider.ID)
		if err != nil {
			return errors.New("credential status unavailable")
		}
		if found {
			if retired == nil {
				retired = map[string]string{}
			}
			retired[provider.ID] = provider.ConnectionFingerprint()
		}
	}
	if len(retired) == 0 {
		retired = nil
	}
	next.RetiredModelBindings = retired
	return nil
}

func (g *Server) hasModelCredential(id string) (bool, error) {
	found, err := g.secrets.HasAIProviderAPIKey(id)
	if err != nil || found {
		return found, err
	}
	return g.secrets.HasWebSearchProviderAPIKey(id)
}
