package config

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"slices"
	"strings"
	"sync"

	"github.com/google/jsonschema-go/jsonschema"
)

const SourcesConfigured = "configured"
const SourcesConnected = "connected"
const ModelFileLimit = 1 << 20

var ErrModelRevision = errors.New("model configuration changed; preview again")

var ModelFileSchema = sync.OnceValues(func() (*jsonschema.Schema, error) {
	schema, err := jsonschema.For[ModelFile](nil)
	if err != nil {
		return nil, err
	}
	schema.Schema = "https://json-schema.org/draft/2020-12/schema"
	schema.Properties["version"].Const = new(any(1))
	return schema, nil
})

var resolvedModelFileSchema = sync.OnceValues(func() (*jsonschema.Resolved, error) {
	schema, err := ModelFileSchema()
	if err != nil {
		return nil, err
	}
	return schema.Resolve(nil)
})

func (c *AIConfig) ConfiguredModelsOnly() bool {
	return c != nil && c.ModelSources == SourcesConfigured
}

type ModelFile struct {
	Version        int                `json:"version"`
	Providers      []PortableProvider `json:"providers"`
	CurrentModelID string             `json:"current_model_id"`
}

type PortableProvider struct {
	RequireAPIKey         bool                 `json:"require_api_key,omitempty"`
	ID                    string               `json:"id"`
	Type                  string               `json:"type"`
	Name                  string               `json:"name,omitempty"`
	Enabled               *bool                `json:"enabled,omitempty"`
	BaseURL               string               `json:"base_url,omitempty"`
	AuthMethod            string               `json:"auth_method,omitempty"`
	StrictToolSchema      *bool                `json:"strict_tool_schema,omitempty"`
	ResponsesContinuation *bool                `json:"responses_continuation,omitempty"`
	WebSearch             *AIProviderWebSearch `json:"web_search,omitempty"`
	WebFetch              *AIProviderWebFetch  `json:"web_fetch,omitempty"`
	Models                []AIProviderModel    `json:"models,omitempty"`
	ModelSelection        *AIModelSelection    `json:"model_selection,omitempty"`
}

func portableProvider(p AIProvider) PortableProvider {
	return PortableProvider{RequireAPIKey: p.RequireAPIKey, ID: p.ID, Type: p.Type, Name: p.Name, Enabled: p.Enabled, BaseURL: p.BaseURL, AuthMethod: p.AuthMethod, StrictToolSchema: p.StrictToolSchema, ResponsesContinuation: p.ResponsesContinuation, WebSearch: p.WebSearch, WebFetch: p.WebFetch, Models: p.Models, ModelSelection: p.ModelSelection}
}

func (p PortableProvider) local() AIProvider {
	return AIProvider{RequireAPIKey: p.RequireAPIKey, ID: p.ID, Type: p.Type, Name: p.Name, Enabled: p.Enabled, BaseURL: p.BaseURL, AuthMethod: p.AuthMethod, StrictToolSchema: p.StrictToolSchema, ResponsesContinuation: p.ResponsesContinuation, WebSearch: p.WebSearch, WebFetch: p.WebFetch, Models: p.Models, ModelSelection: p.ModelSelection}
}

func publicModelURL(raw string) bool {
	parsed, err := url.Parse(raw)
	return err == nil && (parsed.Scheme == "http" || parsed.Scheme == "https") && parsed.Hostname() != "" && parsed.User == nil && !strings.ContainsAny(raw, "?#\\")
}

func (file ModelFile) Validate() error {
	if file.Version != 1 || file.Providers == nil {
		return errors.New("expected version 1 and a providers array")
	}
	profile := AIModelProfile{Providers: []AIProvider{}, CurrentModelID: file.CurrentModelID}
	for _, p := range file.Providers {
		provider := p.local()
		if strings.TrimSpace(p.ID) != p.ID || p.ID == "platform" || p.ID == "desktop" || strings.HasPrefix(p.ID, "desktop:") || p.Type != strings.ToLower(strings.TrimSpace(p.Type)) || p.Type == "redeven_platform" {
			return errors.New("invalid or reserved provider identity")
		}
		if p.BaseURL != "" && !publicModelURL(p.BaseURL) {
			return errors.New("endpoint must not contain credentials, a query or a fragment")
		}
		if p.ModelSelection != nil && (p.ModelSelection.SelectedModels == nil || len(p.ModelSelection.DisabledModels) != 0 || len(p.Models) != 0) {
			return errors.New("use one explicit model selection")
		}
		models := slices.Clone(p.Models)
		if p.ModelSelection != nil {
			models = append(models, p.ModelSelection.CustomModels...)
			models = append(models, p.ModelSelection.ModelOverrides...)
		}
		for _, model := range models {
			for _, source := range model.ReasoningCapability.SourceURLs {
				if !publicModelURL(source) {
					return errors.New("unsafe model evidence URL")
				}
			}
		}
		if provider.EffectiveAuthMethod() == AIAuthChatGPT {
			provider.AccountID = "local-binding-required"
		}
		profile.Providers = append(profile.Providers, provider)
	}
	return profile.Validate()
}

func DecodeModelFile(raw []byte) (ModelFile, error) {
	var file ModelFile
	if len(raw) > ModelFileLimit {
		return file, errors.New("model file exceeds size limit")
	}
	var data any
	schema, err := resolvedModelFileSchema()
	if err != nil {
		return file, err
	}
	if !unambiguousModelJSON(json.NewDecoder(bytes.NewReader(raw)), 0) || json.Unmarshal(raw, &data) != nil || schema.Validate(data) != nil {
		return file, errors.New("document does not match the model profile schema")
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if dec.Decode(&file) != nil || dec.Decode(new(any)) != io.EOF {
		return ModelFile{}, errors.New("invalid model file or unsupported field")
	}
	return file, file.Validate()
}

func unambiguousModelJSON(dec *json.Decoder, depth int) bool {
	if depth > 32 {
		return false
	}
	token, err := dec.Token()
	if err != nil {
		return false
	}
	delim, nested := token.(json.Delim)
	if !nested {
		return true
	}
	seen := map[string]bool{}
	for dec.More() {
		if delim == '{' {
			key, err := dec.Token()
			name, ok := key.(string)
			if err != nil || !ok || seen[name] {
				return false
			}
			seen[name] = true
		}
		if !unambiguousModelJSON(dec, depth+1) {
			return false
		}
	}
	_, err = dec.Token()
	return err == nil
}

func (c *AIConfig) ExportModels(id string) (ModelFile, error) {
	profile := c.ModelProfile()
	file := ModelFile{Version: 1, Providers: []PortableProvider{}, CurrentModelID: profile.CurrentModelID}
	for _, provider := range profile.Providers {
		if id == "" || id == provider.ID {
			file.Providers = append(file.Providers, portableProvider(provider))
		}
	}
	if id != "" {
		if len(file.Providers) == 0 {
			return ModelFile{}, errors.New("provider not found")
		}
		if !strings.HasPrefix(file.CurrentModelID, id+"/") {
			file.CurrentModelID = ""
		}
	}
	return file, file.Validate()
}

func CheckModelBindings(known, next []AIProvider) error {
	seen := make(map[string]string, len(known))
	for _, provider := range known {
		seen[strings.TrimSpace(provider.ID)] = provider.ConnectionFingerprint()
	}
	for _, provider := range next {
		if binding, exists := seen[strings.TrimSpace(provider.ID)]; exists && binding != provider.ConnectionFingerprint() {
			return fmt.Errorf("provider %s has a different connection; use a new provider ID", provider.ID)
		}
	}
	return nil
}

func (p AIProvider) ConnectionFingerprint() string {
	raw, _ := json.Marshal([]string{strings.ToLower(strings.TrimSpace(p.Type)), strings.TrimSpace(p.BaseURL), p.EffectiveAuthMethod(), p.AccountID})
	digest := sha256.Sum256(raw)
	return hex.EncodeToString(digest[:])
}

type ModelChange struct {
	Target   string          `json:"-"`
	Mode     string          `json:"mode"`
	File     json.RawMessage `json:"file,omitempty"`
	Revision string          `json:"revision,omitempty"`
}

type ModelPreview struct {
	Revision  string   `json:"revision"`
	Changed   bool     `json:"changed"`
	Sources   string   `json:"sources"`
	Default   string   `json:"default"`
	Providers []string `json:"providers"`
	Endpoints []string `json:"endpoints"`
	Selected  []string `json:"selected"`
	Removed   []string `json:"removed"`
}

func modelRevision(c *AIConfig) string {
	if c == nil {
		c = &AIConfig{}
	}
	raw, _ := json.Marshal([]any{c.ModelProfile(), c.ModelSources, c.PreviousModels, c.RetiredModelBindings})
	digest := sha256.Sum256(raw)
	return hex.EncodeToString(digest[:])
}

func selectedModelIDs(providers []AIProvider) []string {
	ids := []string{}
	for _, provider := range providers {
		if !provider.IsEnabled() {
			continue
		}
		if provider.ModelSelection != nil {
			for _, name := range provider.ModelSelection.SelectedModels {
				ids = append(ids, provider.ID+"/"+name)
			}
		} else {
			for _, model := range provider.Models {
				ids = append(ids, provider.ID+"/"+model.ModelName)
			}
		}
	}
	return ids
}

func (change ModelChange) Plan(current *AIConfig) (AIConfig, ModelPreview, error) {
	var next AIConfig
	if current != nil {
		next = *current
	}
	var result ModelPreview
	start := modelRevision(current)
	scope, err := json.Marshal([]any{start, change.Target, change.Mode, change.File})
	if err != nil {
		return next, result, errors.New("invalid model document")
	}
	digest := sha256.Sum256(scope)
	receipt := hex.EncodeToString(digest[:])
	if change.Revision != "" && change.Revision != receipt {
		return next, result, ErrModelRevision
	}
	before := next.ModelProfile()
	previous := next.PreviousModels
	if change.Mode == "restore" {
		if previous == nil || len(change.File) != 0 {
			return next, result, errors.New("no previous model configuration to restore")
		}
		next.Providers = previous.Providers
		next.CurrentModelID = previous.CurrentModelID
		next.ModelSources = SourcesConnected
		next.PreviousModels = nil
	} else {
		if change.Mode != "add" && change.Mode != "replace" {
			return next, result, errors.New("expected add, replace or restore")
		}
		file, err := DecodeModelFile(change.File)
		if err != nil {
			return next, result, err
		}
		known := slices.Clone(before.Providers)
		if previous != nil {
			known = append(known, previous.Providers...)
		}
		incoming := make([]AIProvider, 0, len(file.Providers))
		for _, item := range file.Providers {
			provider := item.local()
			if provider.EffectiveAuthMethod() == AIAuthChatGPT {
				for _, original := range known {
					if original.ID == provider.ID {
						provider.AccountID = original.AccountID
						break
					}
				}
				if provider.AccountID == "" {
					return next, result, errors.New("bind the ChatGPT connection locally before importing")
				}
			}
			incoming = append(incoming, provider)
		}
		if err := CheckModelBindings(known, incoming); err != nil {
			return next, result, err
		}
		if change.Mode == "replace" {
			if len(incoming) != 0 && (file.CurrentModelID == "" || !slices.Contains(selectedModelIDs(incoming), file.CurrentModelID)) {
				return next, result, errors.New("replacement requires a selected, enabled default model")
			}
			if previous == nil {
				base := before
				base.Providers = append([]AIProvider{}, before.Providers...)
				previous = &base
			}
			next.PreviousModels = previous
			next.Providers = incoming
			next.CurrentModelID = file.CurrentModelID
			next.ModelSources = SourcesConfigured
		} else {
			next.Providers = slices.Clone(before.Providers)
			for _, provider := range incoming {
				index := slices.IndexFunc(next.Providers, func(p AIProvider) bool { return p.ID == provider.ID })
				if index < 0 {
					next.Providers = append(next.Providers, provider)
				} else {
					next.Providers[index] = provider
				}
			}
			if next.CurrentModelID == "" {
				next.CurrentModelID = file.CurrentModelID
			}
			if next.ModelSources == "" {
				next.ModelSources = SourcesConnected
			}
		}
	}
	if err := next.Validate(); err != nil {
		return next, result, err
	}
	result = ModelPreview{Revision: receipt, Changed: start != modelRevision(&next), Sources: next.ModelSources, Default: next.CurrentModelID, Selected: selectedModelIDs(next.Providers), Providers: []string{}, Removed: []string{}}
	result.Endpoints = []string{}
	for _, p := range next.Providers {
		result.Providers = append(result.Providers, p.ID)
		if p.BaseURL != "" {
			if !publicModelURL(p.BaseURL) {
				return next, result, errors.New("unsafe endpoint in target configuration")
			}
			result.Endpoints = append(result.Endpoints, p.ID+": "+p.BaseURL)
		}
	}
	for _, name := range selectedModelIDs(before.Providers) {
		if !slices.Contains(result.Selected, name) {
			result.Removed = append(result.Removed, name)
		}
	}
	return next, result, nil
}
