package pluginflower

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/url"
	"slices"
	"strings"

	uritemplate "github.com/yosida95/uritemplate/v3"
)

// Profile requests behavior and resources. Only the trusted product grant
// editor writes Grants; no profile field can confer authority.
type Profile struct {
	ID             string         `json:"id"`
	Title          string         `json:"title,omitempty"`
	Instructions   string         `json:"instructions"`
	Methods        []string       `json:"methods"`
	ContextMethods []string       `json:"context_methods,omitempty"`
	Skills         []Skill        `json:"skills,omitempty"`
	HostTools      []string       `json:"host_tools,omitempty"`
	MCPSlots       []MCPSlot      `json:"mcp_slots,omitempty"`
	MCPComponents  []MCPComponent `json:"mcp_components,omitempty"`
}
type Skill struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Content     string `json:"content"`
}
type MCPSlot struct {
	ID          string `json:"id"`
	Required    bool   `json:"required"`
	Description string `json:"description"`
}
type MCPCredential struct {
	Name      string `json:"name"`
	SecretRef string `json:"secret_ref"`
}
type MCPComponent struct {
	ConnectorID string          `json:"connector_id,omitempty"`
	ID          string          `json:"id"`
	Slot        string          `json:"slot"`
	Transport   string          `json:"transport"`
	Command     string          `json:"command,omitempty"`
	Args        []string        `json:"args,omitempty"`
	URL         string          `json:"url,omitempty"`
	Credentials []MCPCredential `json:"credentials,omitempty"`
}
type MCPSelectedTool struct {
	Name         string          `json:"name"`
	Description  string          `json:"description"`
	Schema       json.RawMessage `json:"schema"`
	OutputSchema json.RawMessage `json:"output_schema,omitempty"`
}

type MCPSelection struct {
	NativeTools []MCPSelectedTool `json:"native_tools,omitempty"`
	Slot        string            `json:"slot"`
	ID          string            `json:"id"`
	Revision    int64             `json:"revision"`
	Tools       bool              `json:"tools"`
	Resources   bool              `json:"resources"`
	Prompts     bool              `json:"prompts"`
	Access      MCPAccess         `json:"access"`
}
type MCPAccess struct {
	ToolDigests       map[string]string     `json:"tool_digests,omitempty"`
	ResourceURIs      []string              `json:"resource_uris,omitempty"`
	ResourceTemplates []MCPResourceTemplate `json:"resource_templates,omitempty"`
	PromptNames       []string              `json:"prompt_names,omitempty"`
}
type MCPResourceTemplate struct {
	URI string `json:"uri"`
	// An absent parameter constraint authorizes that template parameter's full
	// domain. The trusted grant editor must present this scope explicitly.
	Parameters map[string][]string `json:"parameters,omitempty"`
}

func (a MCPAccess) AllowsResource(uri string) bool {
	if slices.Contains(a.ResourceURIs, uri) {
		return true
	}
	for _, allowed := range a.ResourceTemplates {
		template, err := uritemplate.New(allowed.URI)
		if err != nil {
			continue
		}
		values := template.Match(uri)
		if values == nil {
			continue
		}
		valid := true
		for key, options := range allowed.Parameters {
			value, ok := values[key]
			if !ok || value.T != uritemplate.ValueTypeString || !slices.Contains(options, value.String()) {
				valid = false
				break
			}
		}
		if valid {
			return true
		}
	}
	return false
}

type Grants struct {
	SelectedThreads []SelectedThread `json:"selected_threads,omitempty"`
	HostTools       []string         `json:"host_tools,omitempty"`
	MCP             []MCPSelection   `json:"mcp,omitempty"`
	Skills          []string         `json:"skills,omitempty"`
	ModelID         string           `json:"model_id,omitempty"`
	PermissionType  string           `json:"permission_type,omitempty"`
}
type SelectedThread struct {
	ID          string `json:"id"`
	Thread      string `json:"thread"`
	Namespace   string `json:"namespace"`
	Fingerprint string `json:"fingerprint"`
	Access      string `json:"access"`
}

func DecodeProfile(raw json.RawMessage) (Profile, error) {
	var p Profile
	if err := decodeClosed(raw, &p); err != nil {
		return p, err
	}
	if p.ID == "" || len(p.ID) > 128 || len(p.Instructions) > 64000 || len(p.Title) > 256 || len(p.Skills) > 32 || len(p.MCPSlots) > 32 || len(p.MCPComponents) > 32 {
		return p, ErrInvalid
	}
	for _, names := range [][]string{p.Methods, p.ContextMethods, p.HostTools} {
		if len(names) > 128 {
			return p, ErrInvalid
		}
		seen := map[string]bool{}
		for _, name := range names {
			if name == "" || len(name) > 128 || seen[name] {
				return p, ErrInvalid
			}
			seen[name] = true
		}
	}
	seen := map[string]bool{}
	for _, skill := range p.Skills {
		if skill.Name == "" || len(skill.Name) > 128 || seen[skill.Name] || len(skill.Description) > 4096 || len(skill.Content) == 0 || len(skill.Content) > 64000 {
			return p, ErrInvalid
		}
		seen[skill.Name] = true
	}
	slots := map[string]bool{}
	for _, slot := range p.MCPSlots {
		if slot.ID == "" || len(slot.ID) > 128 || slots[slot.ID] || len(slot.Description) > 4096 {
			return p, ErrInvalid
		}
		slots[slot.ID] = true
	}
	seen = map[string]bool{}
	for _, component := range p.MCPComponents {
		if component.ID == "" || len(component.ID) > 128 || seen[component.ID] || !slots[component.Slot] || len(component.Args) > 64 || len(component.Credentials) > 64 {
			return p, ErrInvalid
		}
		seen[component.ID] = true
		credentials := map[string]bool{}
		for _, credential := range component.Credentials {
			if credential.Name == "" || len(credential.Name) > 128 || credential.SecretRef == "" || len(credential.SecretRef) > 512 || credentials[credential.Name] {
				return p, ErrInvalid
			}
			credentials[credential.Name] = true
		}
		for _, arg := range component.Args {
			if len(arg) > 8192 || strings.ContainsRune(arg, 0) {
				return p, ErrInvalid
			}
		}
		switch component.Transport {
		case "stdio":
			if component.Command == "" || len(component.Command) > 4096 || strings.ContainsRune(component.Command, 0) || component.URL != "" || component.ConnectorID != "" {
				return p, ErrInvalid
			}
		case "streamable_http":
			parsed, err := url.Parse(component.URL)
			if err != nil || parsed.Host == "" || parsed.Scheme != "https" && parsed.Scheme != "http" || parsed.User != nil || parsed.Fragment != "" || len(component.URL) > 8192 || component.Command != "" || len(component.Args) > 0 || len(component.ConnectorID) > 128 || len(component.Credentials) > 0 {
				return p, ErrInvalid
			}
		default:
			return p, ErrInvalid
		}
	}
	return p, nil
}
func DecodeGrants(raw json.RawMessage, p Profile) (Grants, error) {
	var g Grants
	if err := decodeClosed(raw, &g); err != nil {
		return g, err
	}
	if len(g.HostTools) > 128 || len(g.MCP) > 32 || len(g.Skills) > 128 || len(g.ModelID) > 512 {
		return g, ErrInvalid
	}
	if len(g.SelectedThreads) > 128 {
		return g, ErrInvalid
	}
	ids := map[string]bool{}
	for _, sel := range g.SelectedThreads {
		if !strings.HasPrefix(sel.ID, "pfs_") || len(sel.ID) > 128 || ids[sel.ID] || sel.Thread == "" || sel.Namespace == "" || sel.Fingerprint == "" || (sel.Access != "read" && sel.Access != "continue") {
			return g, ErrInvalid
		}
		ids[sel.ID] = true
	}
	if g.PermissionType != "" && g.PermissionType != "readonly" && g.PermissionType != "approval_required" && g.PermissionType != "full_access" {
		return g, ErrInvalid
	}
	for _, names := range [][]string{g.HostTools, g.Skills} {
		seen := map[string]bool{}
		for _, name := range names {
			if name == "" || len(name) > 512 || seen[name] {
				return g, ErrInvalid
			}
			seen[name] = true
		}
	}
	for _, name := range g.HostTools {
		if !slices.Contains(p.HostTools, name) {
			return g, ErrInvalid
		}
	}
	slots := map[string]bool{}
	for _, selected := range g.MCP {
		if selected.ID == "" || selected.Revision < 1 || slots[selected.Slot] || !slices.ContainsFunc(p.MCPSlots, func(s MCPSlot) bool { return s.ID == selected.Slot }) {
			return g, ErrInvalid
		}
		if len(selected.NativeTools) > 128 || len(selected.NativeTools) > 0 && !strings.HasPrefix(selected.ID, "native_") {
			return g, ErrInvalid
		}
		toolNames := map[string]bool{}
		for _, tool := range selected.NativeTools {
			if tool.Name == "" || len(tool.Name) > 128 || toolNames[tool.Name] || len(tool.Description) > 8192 || len(tool.Schema) > 65536 || !json.Valid(tool.Schema) || len(tool.OutputSchema) > 65536 || len(tool.OutputSchema) > 0 && !json.Valid(tool.OutputSchema) {
				return g, ErrInvalid
			}
			toolNames[tool.Name] = true
		}
		a := selected.Access
		if len(a.ToolDigests) > 128 || len(a.ResourceURIs) > 256 || len(a.ResourceTemplates) > 128 || len(a.PromptNames) > 128 || !selected.Tools && len(a.ToolDigests) > 0 || !selected.Resources && (len(a.ResourceURIs) > 0 || len(a.ResourceTemplates) > 0) || !selected.Prompts && len(a.PromptNames) > 0 {
			return g, ErrInvalid
		}
		for name, digest := range a.ToolDigests {
			decoded, err := hex.DecodeString(digest)
			if name == "" || len(name) > 128 || err != nil || len(decoded) != sha256.Size {
				return g, ErrInvalid
			}
		}
		for _, names := range [][]string{a.ResourceURIs, a.PromptNames} {
			seen := map[string]bool{}
			for _, name := range names {
				if name == "" || len(name) > 8192 || seen[name] {
					return g, ErrInvalid
				}
				seen[name] = true
			}
		}
		for _, allowed := range a.ResourceTemplates {
			if allowed.URI == "" || len(allowed.URI) > 8192 || len(allowed.Parameters) > 64 {
				return g, ErrInvalid
			}
			if _, err := uritemplate.New(allowed.URI); err != nil {
				return g, ErrInvalid
			}
			for key, values := range allowed.Parameters {
				if key == "" || len(key) > 128 || len(values) == 0 || len(values) > 128 {
					return g, ErrInvalid
				}
				for _, value := range values {
					if len(value) > 8192 {
						return g, ErrInvalid
					}
				}
			}
		}
		slots[selected.Slot] = true
	}
	return g, nil
}
func Digest(raw json.RawMessage) string { sum := sha256.Sum256(raw); return hex.EncodeToString(sum[:]) }

// Defaults select future conversations; they do not revoke the effective tool
// and resource grants of an already admitted turn.
func ExecutionGrantsDigest(raw json.RawMessage) string {
	var fields map[string]json.RawMessage
	if json.Unmarshal(raw, &fields) != nil {
		return Digest(raw)
	}
	delete(fields, "model_id")
	delete(fields, "permission_type")
	delete(fields, "selected_threads") // each shared execution revalidates its exact resource grant
	canonical, err := json.Marshal(fields)
	if err != nil {
		return Digest(raw)
	}
	return Digest(canonical)
}

// Edits can only subtract from reviewed authority. New requested tools/slots
// receive no grant; a changed component loses only its affected connection.
// Closed decoding makes unknown future declarations fail conservatively.
func retainedProfileGrants(left, right, rawGrants json.RawMessage) json.RawMessage {
	empty := json.RawMessage(`{}`)
	previous, err := DecodeProfile(left)
	if err != nil {
		return empty
	}
	next, err := DecodeProfile(right)
	if err != nil || previous.ID != next.ID {
		return empty
	}
	grants, err := DecodeGrants(rawGrants, previous)
	if err != nil {
		return empty
	}
	grants.HostTools = slices.DeleteFunc(grants.HostTools, func(name string) bool { return !slices.Contains(next.HostTools, name) })
	components := func(profile Profile, slot string) []byte {
		byID := map[string]MCPComponent{}
		for _, component := range profile.MCPComponents {
			if component.Slot == slot {
				byID[component.ID] = component
			}
		}
		raw, _ := json.Marshal(byID)
		return raw
	}
	grants.MCP = slices.DeleteFunc(grants.MCP, func(grant MCPSelection) bool {
		return !slices.ContainsFunc(next.MCPSlots, func(slot MCPSlot) bool { return slot.ID == grant.Slot }) || !bytes.Equal(components(previous, grant.Slot), components(next, grant.Slot))
	})
	raw, err := json.Marshal(grants)
	if err != nil {
		return empty
	}
	if _, err := DecodeGrants(raw, next); err != nil {
		return empty
	}
	return raw
}

func decodeClosed(raw []byte, out any) error {
	if len(raw) == 0 || len(raw) > 1<<20 {
		return ErrInvalid
	}
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	if err := d.Decode(out); err != nil {
		return errors.Join(ErrInvalid, err)
	}
	if err := d.Decode(new(any)); err != io.EOF {
		return ErrInvalid
	}
	return nil
}
