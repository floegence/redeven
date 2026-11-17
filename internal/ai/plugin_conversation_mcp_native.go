package ai

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"

	"github.com/floegence/redeven/internal/pluginflower"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redevplugin/v3/pkg/capability"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// Protocol framing stays with the official MCP SDK. The installed platform
// owns process/network admission, credentials, revocation and resource teardown.
type PluginFlowerMCPHost interface {
	ConnectMCP(context.Context, *session.Meta, capability.ExecutionBinding, pluginflower.MCPComponent, *mcp.ClientOptions) (*mcp.ClientSession, error)
	InspectMCP(context.Context, *session.Meta, PluginFlowerMCPConfigurationRequest) (json.RawMessage, error)
}

type pluginNativeMCPKey struct{}
type pluginMCPInspectionKey struct{}
type pluginMCPInspection struct {
	Owner     pluginflower.Owner
	BindingID string
	Revision  int64
}

func nativeMCPID(binding pluginflower.Binding, component pluginflower.MCPComponent) string {
	raw, _ := json.Marshal(component)
	return "native_" + strings.TrimPrefix(pluginflower.Digest([]byte(binding.ID+"\x00"+binding.Fingerprint+"\x00"+string(raw))), "sha256:")[:32]
}

func nativeMCPRecord(binding pluginflower.Binding, component pluginflower.MCPComponent) mcpServerRecord {
	transport := "http"
	if component.Transport == "stdio" {
		transport = "stdio"
	}
	return mcpServerRecord{MCPServerInput: MCPServerInput{ID: nativeMCPID(binding, component), Revision: 1, Name: component.ID, Transport: transport, URL: component.URL, Command: component.Command, Args: slices.Clone(component.Args), Enabled: true}, Tools: []mcpToolRecord{}, CheckedAt: 1, nativeSlot: component.Slot}
}

func nativeMCPDescriptors(binding pluginflower.Binding, profile pluginflower.Profile) []MCPServerView {
	out := []MCPServerView{}
	for _, component := range profile.MCPComponents {
		record := nativeMCPRecord(binding, component)
		out = append(out, MCPServerView{ID: record.ID, Revision: record.Revision, Name: record.Name, Transport: record.Transport, URL: record.URL, Command: record.Command, Args: record.Args, Enabled: true, CheckedAt: 1, Tools: []mcpToolRecord{}, HeaderKeys: []string{}, EnvKeys: []string{}, NativeSlot: component.Slot})
	}
	return out
}

// The records are an invocation-local projection of the existing binding and
// exact reviewed tool schemas, never a second installed/global MCP registry.
func (s *Service) pluginNativeMCPContext(ctx context.Context, meta *session.Meta, binding pluginflower.Binding, source capability.ExecutionBinding) (context.Context, error) {
	profile, err := pluginflower.DecodeProfile(binding.Profile)
	if err != nil {
		return ctx, err
	}
	grants, err := pluginflower.DecodeGrants(binding.Grants, profile)
	if err != nil {
		return ctx, err
	}
	if len(profile.MCPComponents) == 0 {
		return ctx, nil
	}
	s.mu.Lock()
	host, ok := s.pluginFlowerHost.(PluginFlowerMCPHost)
	s.mu.Unlock()
	if !ok {
		return ctx, errors.New("native MCP integration is unavailable")
	}
	authority := pluginFlowerAuthority{BindingID: binding.ID, ProfileDigest: pluginflower.Digest(binding.Profile), GrantsDigest: pluginflower.ExecutionGrantsDigest(binding.Grants), Source: source}
	records := nativeMCPRecords(binding, profile, grants)
	for index, component := range profile.MCPComponents {
		record := &records[index]
		record.nativeConnect = func(ctx context.Context, options *mcp.ClientOptions) (*mcp.ClientSession, error) {
			ctx = context.WithValue(ctx, pluginFlowerInvocationKey{}, authority)
			if err := s.validatePluginFlowerResult(ctx, meta, binding.Owner, binding.ID, source); err != nil {
				return nil, err
			}
			return host.ConnectMCP(ctx, meta, source, component, options)
		}
	}
	return context.WithValue(ctx, pluginNativeMCPKey{}, records), nil
}

func (m *mcpManager) scopedServersLocked(ctx context.Context) []mcpServerRecord {
	records := m.allServersLocked()
	if native, ok := ctx.Value(pluginNativeMCPKey{}).([]mcpServerRecord); ok {
		return append(records, native...)
	}
	if run, ok := ctx.Value(pluginMCPAuthorityKey{}).(*pluginFlowerRun); ok {
		return append(records, run.nativeMCP...)
	}
	return records
}

func pluginMCPInspect(ctx context.Context, c pluginClientScope, input PluginFlowerMCPConfigurationRequest) (json.RawMessage, error) {
	inspection, ok := ctx.Value(pluginMCPInspectionKey{}).(pluginMCPInspection)
	if !ok || inspection.Owner != c.owner || inspection.BindingID != c.bindingID || input.Installation != c.owner.Installation || input.BindingID != c.bindingID {
		return nil, pluginflower.ErrUnavailable
	}
	binding, err := c.service.pluginFlower.Get(ctx, c.owner, c.bindingID)
	if err != nil || binding.Revision != inspection.Revision {
		return nil, pluginflower.ErrConflict
	}
	authority, ok := ctx.Value(pluginFlowerInvocationKey{}).(pluginFlowerAuthority)
	if !ok {
		return nil, pluginflower.ErrUnavailable
	}
	selection := MCPConnectionSelection{ID: input.ConnectionID, Revision: input.Revision, Tools: true, Resources: true, Prompts: true}
	return c.service.mcpManager.content(ctx, selection, input.Input, mcpSessionHooks{authorize: func(ctx context.Context) error {
		if err := c.service.validatePluginFlowerResult(ctx, c.meta, c.owner, c.bindingID, authority.Source); err != nil {
			return err
		}
		current, err := c.service.pluginFlower.Get(ctx, c.owner, c.bindingID)
		if err != nil || current.Revision != inspection.Revision {
			return pluginflower.ErrConflict
		}
		return nil
	}})
}

func nativeMCPRecords(binding pluginflower.Binding, profile pluginflower.Profile, grants pluginflower.Grants) []mcpServerRecord {
	records := []mcpServerRecord{}
	for _, component := range profile.MCPComponents {
		record := nativeMCPRecord(binding, component)
		for _, grant := range grants.MCP {
			if grant.ID == record.ID && grant.Revision == record.Revision && grant.Slot == component.Slot {
				for _, tool := range grant.NativeTools {
					record.Tools = append(record.Tools, mcpToolRecord{Name: tool.Name, Description: tool.Description, Schema: tool.Schema, OutputSchema: tool.OutputSchema})
				}
			}
		}
		records = append(records, record)
	}
	return records
}
