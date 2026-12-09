// Package agentworkpolicy adapts platform-issued agent.work bindings to Automation.
package agentworkpolicy

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sync"

	"github.com/floegence/redeven/internal/automation/worksource"
	"github.com/floegence/redevplugin/v3/pkg/agentwork"
	"github.com/floegence/redevplugin/v3/pkg/capability"
	"github.com/floegence/redevplugin/v3/pkg/capabilitycontract"
)

type Policy struct {
	Check func(context.Context, capability.ExecutionBinding) error
}

func binding(raw json.RawMessage) (capability.ExecutionBinding, error) {
	var b capability.ExecutionBinding
	if err := json.Unmarshal(raw, &b); err != nil {
		return b, err
	}
	if b.RouteKind != capability.RouteCapability || b.CapabilityID != "agent.work" || b.PluginInstanceID == "" || b.OwnerUserHash == "" || b.OwnerEnvHash == "" || b.Quota.ExpiresAt.IsZero() {
		return b, errors.New("invalid agent.work binding")
	}
	return b, capability.ValidateExecutionBinding(b)
}
func (Policy) Identity(raw json.RawMessage) (worksource.Identity, error) {
	b, err := binding(raw)
	if err != nil {
		return worksource.Identity{}, err
	}
	return worksource.Identity{Instance: b.PluginInstanceID, Fingerprint: b.ActiveFingerprint, User: b.OwnerUserHash, Environment: b.OwnerEnvHash, ExpiresAt: b.Quota.ExpiresAt}, nil
}
func (p Policy) ValidateContinuation(ctx context.Context, raw json.RawMessage) error {
	b, err := binding(raw)
	if err != nil {
		return err
	}
	if p.Check == nil {
		return errors.New("agent.work continuation unavailable")
	}
	return p.Check(ctx, b)
}

var pluginResultSchema = sync.OnceValues(func() (map[string]any, error) {
	contract, err := agentwork.Contract()
	if err != nil {
		return nil, err
	}
	for _, method := range contract.Contract.Methods {
		if method.Name == "agent.work.get" {
			properties, _ := method.ResponseSchema["properties"].(map[string]any)
			if schema, ok := properties["result_json"].(map[string]any); ok {
				return schema, nil
			}
		}
	}
	return nil, errors.New("published agent.work result_json schema is unavailable")
})

// ValidateResult checks the published response contract against the JSON
// representation retained by the store. RawMessage persistence compacts and
// escapes JSON; validating only the input can admit an undeliverable result.
func (Policy) ValidateResult(data json.RawMessage) error {
	if !json.Valid(data) {
		return errors.New("invalid plugin result")
	}
	schema, err := pluginResultSchema()
	if err != nil {
		return err
	}
	retained, err := json.Marshal(data)
	if err != nil {
		return err
	}
	if err := capabilitycontract.ValidateValue(schema, string(retained)); err != nil {
		encoded, _ := json.Marshal(schema)
		return fmt.Errorf("result must satisfy published agent.work result_json schema %s after storage encoding: %w", encoded, err)
	}
	return nil
}
