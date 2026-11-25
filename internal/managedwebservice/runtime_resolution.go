package managedwebservice

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"maps"
	"strings"

	pfregistry "github.com/floegence/redeven/internal/portforward/registry"
)

const runtimeSpecIdentitySchemaVersion = 2

type resolvedRuntime struct {
	Template              Template
	BaseSpec              TemplateSpec
	Spec                  TemplateSpec
	Configuration         serviceConfiguration
	ConfigurationJSON     string
	ConfigurationSHA256   string
	Release               ReleaseIdentity
	Binding               runtimeBinding
	Parameters            map[string]string
	RuntimeSpecSHA256     string
	MatchesApplied        bool
	OpeningMatchesApplied bool
}

func (r resolvedRuntime) applyTo(service *pfregistry.ManagedService) {
	if service == nil {
		return
	}
	service.ConfigurationJSON = r.ConfigurationJSON
	service.ConfigurationSHA256 = r.ConfigurationSHA256
}

// resolveRuntimeDefinition loads the current definition and verifies persisted
// configuration identity without requiring that every execution input is present.
// Settings use this read-only boundary to repair missing inputs.
func (m *Manager) resolveRuntimeDefinition(ctx context.Context, service *pfregistry.ManagedService) (*resolvedRuntime, error) {
	if service == nil {
		return nil, serviceError("SERVICE_NOT_FOUND", "The managed Web Service was not found.", 404, false, nil)
	}
	template, err := m.serviceTemplate(ctx, service)
	if err != nil {
		return nil, err
	}
	return m.resolveRuntimeDefinitionWithTemplate(ctx, service, template)
}
func (m *Manager) resolveRuntimeDefinitionWithTemplate(ctx context.Context, service *pfregistry.ManagedService, template *Template) (*resolvedRuntime, error) {
	if template.Spec == nil {
		return nil, serviceError("TEMPLATE_UNAVAILABLE", "The current template runtime definition is unavailable.", 409, true, nil)
	}
	binding, err := decodeRuntimeBinding(service)
	if err != nil {
		return nil, err
	}
	if err := validateRuntimeBindingTemplate(binding, template); err != nil {
		return nil, err
	}
	release, err := decodeReleaseIdentity(service.ReleaseIdentityJSON, service.ReleaseIdentitySHA256)
	if err != nil {
		return nil, serviceError("RELEASE_IDENTITY_INVALID", "The managed Web Service release identity is invalid.", 409, false, err)
	}

	base := cloneTemplateSpec(*template.Spec)
	materialized, err := materializeCurrentRelease(base, *release)
	if err != nil {
		return nil, err
	}
	savedConfiguration, err := decodeServiceConfiguration(service.ConfigurationJSON)
	if err != nil {
		return nil, err
	}
	savedJSON, savedDigest, err := canonicalServiceConfiguration(savedConfiguration)
	if err != nil {
		return nil, err
	}
	if savedJSON != strings.TrimSpace(service.ConfigurationJSON) || savedDigest != strings.TrimSpace(service.ConfigurationSHA256) {
		return nil, serviceError("SERVICE_CONFIGURATION_IDENTITY_MISMATCH", "The managed-service configuration identity has changed.", 409, false, nil)
	}
	effective, err := applyServiceConfiguration(materialized, savedConfiguration, template.Source)
	if err != nil {
		return nil, err
	}
	return &resolvedRuntime{Template: *template, BaseSpec: materialized, Spec: effective, Configuration: savedConfiguration, ConfigurationJSON: savedJSON, ConfigurationSHA256: savedDigest, Release: *release, Binding: *binding}, nil
}

// resolveCurrentRuntime is the sole execution resolver. Missing or invalid
// inputs are rejected before any template script or resource creation runs.
func (m *Manager) resolveCurrentRuntime(ctx context.Context, service *pfregistry.ManagedService) (*resolvedRuntime, error) {
	resolved, err := m.resolveRuntimeDefinition(ctx, service)
	if err != nil {
		return nil, err
	}
	return m.resolveRuntimeInputs(ctx, service, resolved)
}
func (m *Manager) resolveRuntimeInputs(ctx context.Context, service *pfregistry.ManagedService, resolved *resolvedRuntime) (*resolvedRuntime, error) {
	secrets, err := m.serviceSecretDocument(service.ServiceID)
	if err != nil {
		return nil, err
	}
	return resolveRuntimeInputsWithSecrets(service, resolved, secrets)
}

func resolveRuntimeInputsWithSecrets(service *pfregistry.ManagedService, resolved *resolvedRuntime, secrets serviceSecrets) (*resolvedRuntime, error) {
	template, materialized, savedConfiguration := &resolved.Template, resolved.BaseSpec, resolved.Configuration
	release, binding := &resolved.Release, &resolved.Binding
	parameters := map[string]string{}
	maps.Copy(parameters, savedConfiguration.Parameters)
	maps.Copy(parameters, secrets.Parameters)
	validated, _, err := resolveTemplateInputs(materialized, parameters, savedConfiguration.AcceptedNoticeRevisions)
	if err != nil {
		return nil, serviceError("CURRENT_TEMPLATE_PARAMETERS_INCOMPATIBLE", "The current template requires service settings that are not available.", 409, false, err)
	}
	validated.Container = savedConfiguration.Container
	validated.Compose = savedConfiguration.Compose
	validated.Host = savedConfiguration.Host
	validated.SecretEnvironmentNames = append([]string(nil), savedConfiguration.SecretEnvironmentNames...)
	effective, err := applyServiceConfiguration(materialized, validated, template.Source)
	if err != nil {
		return nil, err
	}
	effectiveConfigurationJSON, effectiveConfigurationDigest, err := canonicalServiceConfiguration(validated)
	if err != nil {
		return nil, err
	}
	runtimeDigest, err := currentRuntimeSpecDigest(effective, validated, *release, *binding, secrets, service)
	if err != nil {
		return nil, err
	}
	result := &resolvedRuntime{
		Template: *template, BaseSpec: materialized, Spec: effective, Configuration: validated, ConfigurationJSON: effectiveConfigurationJSON,
		ConfigurationSHA256: effectiveConfigurationDigest, Release: *release, Binding: *binding,
		Parameters: parameters, RuntimeSpecSHA256: templateSourceRuntimeDigest(runtimeDigest, template.SourceRuntimeSHA256),
	}
	result.OpeningMatchesApplied = service.RuntimeSpecSHA256 == result.RuntimeSpecSHA256 || matchesFrozenRuntimeIdentity(result, secrets, service)
	result.MatchesApplied = result.OpeningMatchesApplied || matchesFrozenHostOpeningRevision(result, secrets, service)
	return result, nil
}

func materializeCurrentRelease(base TemplateSpec, release ReleaseIdentity) (TemplateSpec, error) {
	if release.Kind == "none" {
		if base.Kind == DeploymentContainer || (base.Kind == DeploymentHost && base.Host != nil && base.Host.NPM != nil) {
			return TemplateSpec{}, serviceError("RELEASE_TEMPLATE_INCOMPATIBLE", "The saved application release does not belong to the current template source.", 409, false, nil)
		}
		return base, nil
	}
	return materializeReleaseSpec(base, release)
}

func currentRuntimeSpecDigest(spec TemplateSpec, configuration serviceConfiguration, release ReleaseIdentity, binding runtimeBinding, secrets serviceSecrets, service *pfregistry.ManagedService) (string, error) {
	spec = cloneTemplateSpec(spec)
	spec.SchemaVersion = 6
	spec.StartupURL = nil
	spec.Endpoint.Path = ""
	if spec.Host != nil {
		spec.Host.OpenScript = ""
		spec.Host.AfterStartScript = ""
	}
	return runtimeSpecDigestDocument(runtimeSpecIdentitySchemaVersion, spec, configuration, release, binding, secrets, service)
}

func runtimeSpecDigestDocument(version int, spec TemplateSpec, configuration serviceConfiguration, release ReleaseIdentity, binding runtimeBinding, secrets serviceSecrets, service *pfregistry.ManagedService) (string, error) {
	configuration.AcceptedNoticeRevisions = nil
	document := struct {
		SchemaVersion int                  `json:"schema_version"`
		Spec          TemplateSpec         `json:"spec"`
		Configuration serviceConfiguration `json:"configuration"`
		Release       ReleaseIdentity      `json:"release"`
		Binding       runtimeBinding       `json:"runtime_binding"`
		Secrets       serviceSecrets       `json:"secrets"`
		WorkspacePath string               `json:"workspace_path"`
		RuntimePort   int                  `json:"runtime_port"`
	}{
		SchemaVersion: version, Spec: spec, Configuration: configuration,
		Release: release, Binding: binding, Secrets: secrets, WorkspacePath: service.WorkspacePath, RuntimePort: service.RuntimePort,
	}
	raw, err := json.Marshal(document)
	if err != nil {
		return "", err
	}
	digest := sha256.Sum256(raw)
	return hex.EncodeToString(digest[:]), nil
}

func validRuntimeSpecSHA256(value string) bool {
	if len(value) != sha256.Size*2 {
		return false
	}
	for _, char := range value {
		if (char < '0' || char > '9') && (char < 'a' || char > 'f') {
			return false
		}
	}
	return true
}

func templateSourceRuntimeDigest(digest, sourceDigest string) string {
	if sourceDigest == "" {
		return digest
	}
	return requestFingerprint("template-source-v1", digest, sourceDigest)
}

func (m *Manager) serviceTemplate(ctx context.Context, service *pfregistry.ManagedService) (*Template, error) {
	if service.TemplateSourceSHA256 != "" {
		source, err := m.registry.GetTemplateSourceVersion(ctx, service.TemplateID, service.TemplateSourceSHA256)
		if err != nil {
			return nil, err
		}
		if source == nil {
			return nil, serviceError("TEMPLATE_SOURCE_REVIEW_STALE", "The reviewed source is unavailable.", 409, true, nil)
		}
		result, _, err := m.readSourceTemplateWithAvailability(ctx, *source, false)
		return result, err
	}
	source, verified, err := m.registry.GetServiceTemplateSource(ctx, service.ServiceID)
	if err != nil {
		return nil, err
	}
	if source == nil {
		if strings.HasPrefix(service.TemplateID, "git_") {
			return nil, serviceError("TEMPLATE_SOURCE_REVIEW_REQUIRED", "The instance source binding is missing. Restore its verified source binding before running lifecycle actions.", 409, false, nil)
		}
		return m.template(ctx, service.TemplateID, false)
	}
	template, _, err := m.readSourceTemplateWithAvailability(ctx, *source, false)
	if err != nil {
		return nil, err
	}
	if !verified {
		resolved, err := m.resolveRuntimeDefinitionWithTemplate(ctx, service, template)
		if err != nil {
			return nil, err
		}
		resolved, err = m.resolveRuntimeInputs(ctx, service, resolved)
		if err != nil {
			return nil, err
		}
		if !resolved.MatchesApplied {
			return nil, serviceError("TEMPLATE_SOURCE_REVIEW_REQUIRED", "The saved source cannot be verified against this existing instance. Review its source before applying changes.", 409, false, nil)
		}
		if err := m.registry.VerifyServiceTemplateSource(ctx, service.ServiceID, source.SHA256); err != nil {
			return nil, err
		}
	}
	return template, nil
}
