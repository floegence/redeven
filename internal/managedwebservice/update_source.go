package managedwebservice

import (
	"context"
	"fmt"
	"maps"
	"path"
	"reflect"
	"slices"
	"strings"

	templatecontract "github.com/floegence/redeven-service-templates/template"
	pfregistry "github.com/floegence/redeven/internal/portforward/registry"
)

type updateSource struct {
	Template     Template
	Files        []templatecontract.File
	ChangedFiles []string
}

type ReleaseRuntimeChange struct {
	Field   string   `json:"field"`
	Details []string `json:"details,omitempty"`
}

func (m *Manager) matchingUpdateSource(ctx context.Context, bound Template, view ReleaseCandidateResult, target ReleaseIdentity) (*updateSource, error) {
	if bound.GitSource == nil || target.Kind != "oci" || view.RecommendedRelease == nil || !sameReleaseIdentity(*view.RecommendedRelease, target) {
		return nil, nil
	}
	var next *Template
	var files []templatecontract.File
	if snapshot := view.sourceSnapshot; snapshot != nil {
		parsed, err := templatecontract.Read(snapshot.Files)
		if err != nil {
			return nil, err
		}
		record := sourceRecord(*snapshot, parsed)
		if !sameTemplateSource(*bound.GitSource, record) || record.Revision <= bound.Revision {
			return nil, nil
		}
		if reviewedTemplateSource(record.DocumentTemplateID, snapshot.Files) && parsed.Spec.Container.RuntimeProfile == ContainerRuntimeProfileInteractiveDesktop {
			record.ReviewedRuntimeProfile = ContainerRuntimeProfileInteractiveDesktop
		}
		next, err = m.sourceTemplateWithAvailability(ctx, record, parsed, false)
		if err != nil {
			return nil, err
		}
		files = snapshot.Files
	} else {
		record, err := m.registry.GetManagedTemplateSource(ctx, bound.TemplateID)
		if err != nil {
			return nil, err
		}
		if record == nil || !sameTemplateSource(*bound.GitSource, *record) || record.Revision <= bound.Revision {
			return nil, nil
		}
		next, files, err = m.readSourceTemplateWithAvailability(ctx, *record, false)
		if err != nil {
			return nil, err
		}
	}
	if next.RecommendedRelease == nil || !sameReleaseIdentity(*next.RecommendedRelease, target) {
		return nil, nil
	}
	next.SourceRuntimeSHA256 = templateRuntimeFilesDigest(files)
	result := &updateSource{Template: *next, Files: files}
	if bound.SourceRuntimeSHA256 != next.SourceRuntimeSHA256 {
		_, oldFiles, err := m.readSourceTemplateWithAvailability(ctx, *bound.GitSource, false)
		if err != nil {
			return nil, err
		}
		for _, change := range sourceFileChanges(oldFiles, files) {
			if change.Path != templatecontract.Filename && !(path.Dir(change.Path) == "locales" && path.Ext(change.Path) == ".json") {
				result.ChangedFiles = append(result.ChangedFiles, change.Path)
			}
		}
	}
	return result, nil
}

func releaseSourceChanges(before, after TemplateSpec) []ReleaseRuntimeChange {
	var result []ReleaseRuntimeChange
	add := func(field string, old, next any, details ...string) {
		if !reflect.DeepEqual(old, next) {
			result = append(result, ReleaseRuntimeChange{Field: field, Details: details})
		}
	}
	old, next := before.Container, after.Container
	var mounts []string
	for _, mount := range next.Mounts {
		if !containsMount(old.Mounts, mount) {
			mode := "rw"
			if mount.ReadOnly {
				mode = "ro"
			}
			mounts = append(mounts, fmt.Sprintf("%s → %s (%s)", mount.Source, mount.Target, mode))
		}
	}
	add("mounts", old.Mounts, next.Mounts, mounts...)
	var env []string
	for _, key := range slices.Sorted(maps.Keys(next.Environment)) {
		if value, ok := old.Environment[key]; !ok || value != next.Environment[key] {
			env = append(env, key)
		}
	}
	add("environment", old.Environment, next.Environment, env...)
	add("command", [][]string{old.Entrypoint, old.Command}, [][]string{next.Entrypoint, next.Command})
	var ports []string
	for _, port := range next.Ports {
		if !containsPort(old.Ports, port) {
			ports = append(ports, fmt.Sprintf("%s:%d → %d/%s", port.HostIP, port.HostPort, port.ContainerPort, port.Protocol))
		}
	}
	add("ports", old.Ports, next.Ports, ports...)
	add("endpoint", before.Endpoint, after.Endpoint)
	add("startup", before.StartupURL, after.StartupURL)
	add("parameters", runtimeParameters(before.Parameters), runtimeParameters(after.Parameters))
	add("labels", old.Labels, next.Labels)
	add("restartPolicy", old.RestartPolicy, next.RestartPolicy, next.RestartPolicy)
	add("networkMode", old.NetworkMode, next.NetworkMode, next.NetworkMode)
	add("pidMode", old.PIDMode, next.PIDMode, next.PIDMode)
	add("ipcMode", old.IPCMode, next.IPCMode, next.IPCMode)
	add("capAdd", old.CapAdd, next.CapAdd, next.CapAdd...)
	add("capDrop", old.CapDrop, next.CapDrop, next.CapDrop...)
	add("securityOptions", old.SecurityOpts, next.SecurityOpts, next.SecurityOpts...)
	var devices []string
	for _, device := range next.Devices {
		devices = append(devices, device.HostPath+" → "+device.ContainerPath+" ("+device.Permissions+")")
	}
	add("devices", old.Devices, next.Devices, devices...)
	add("privileged", old.Privileged, next.Privileged, fmt.Sprint(next.Privileged))
	add("readOnlyRoot", old.ReadOnlyRoot, next.ReadOnlyRoot, fmt.Sprint(next.ReadOnlyRoot))
	add("containerUser", old.User, next.User, next.User)
	add("memoryBytes", old.MemoryBytes, next.MemoryBytes, fmt.Sprint(next.MemoryBytes))
	add("cpus", old.CPUs, next.CPUs, fmt.Sprint(next.CPUs))
	add("pidsLimit", old.PIDsLimit, next.PIDsLimit, fmt.Sprint(next.PIDsLimit))
	add("sharedMemoryBytes", old.ShmSizeBytes, next.ShmSizeBytes, fmt.Sprint(next.ShmSizeBytes))
	add("runtimeProfile", old.RuntimeProfile, next.RuntimeProfile, next.RuntimeProfile)
	return result
}

func updateChangeNeedsConsent(change ReleaseRuntimeChange) bool {
	switch change.Field {
	case "ports", "mounts", "environment", "command", "startup", "files", "capAdd", "capDrop", "securityOptions", "devices", "privileged", "readOnlyRoot", "containerUser", "runtimeProfile", "networkMode", "pidMode", "ipcMode":
		return true
	}
	return false
}

func sameUpdateNotice(previous, next Template, id string) bool {
	for _, locale := range slices.Sorted(maps.Keys(next.Localizations)) {
		if next.Localizations[locale].Notices[id] != previous.Localizations[locale].Notices[id] {
			return false
		}
	}
	for _, notice := range previous.Notices {
		if notice.ID == id {
			return slices.Contains(next.Notices, notice)
		}
	}
	return false
}

func runtimeParameters(parameters []TemplateParameter) map[string]TemplateParameter {
	result := make(map[string]TemplateParameter, len(parameters))
	for _, param := range parameters {
		param.Label = ""
		param.Description = ""
		result[param.Name] = param
	}
	return result
}

func missingUpdateParameters(before, after []TemplateParameter, saved map[string]string) ([]TemplateParameter, error) {
	previous, next := runtimeParameters(before), runtimeParameters(after)
	for key, value := range saved {
		if def, ok := next[key]; !ok && value != "" || ok && previous[key].Type != def.Type && value != "" {
			return nil, serviceError("CURRENT_TEMPLATE_PARAMETERS_INCOMPATIBLE", "The update would remove or change the type of an existing service setting.", 409, false, nil)
		}
	}
	var missing []TemplateParameter
	for _, param := range after {
		value, ok := saved[param.Name]
		if !ok {
			value = param.Default
		}
		if param.Required && strings.TrimSpace(value) == "" {
			missing = append(missing, param)
		}
	}
	return missing, nil
}

type sourceUpdateTarget struct {
	Service pfregistry.ManagedService
	Runtime *resolvedRuntime
	Secrets *serviceSecrets
}

func (m *Manager) admitUpdateSource(ctx context.Context, service *pfregistry.ManagedService, plan *cachedUpdatePlan, req OperationRequest, accepted map[string]int64) error {
	if plan.Plan.RequiresAdmin && !req.Administrator {
		return serviceError("ADMIN_REQUIRED", "Administrator permission is required for the new runtime settings.", 403, false, nil)
	}
	if plan.Plan.RequiresRuntimeConsent && !req.AcceptRuntimeChanges {
		return serviceError("RISK_ACKNOWLEDGEMENT_REQUIRED", "Accept the runtime changes before updating.", 409, false, nil)
	}
	for key := range req.UpdateParameters {
		if !slices.ContainsFunc(plan.Plan.MissingParameters, func(param TemplateParameter) bool { return param.Name == key }) {
			return serviceError("TEMPLATE_PARAMETER_UNKNOWN", "Only newly required settings may be supplied during this update.", 400, false, nil)
		}
	}
	source := plan.Release.UpdateSource
	if source == nil {
		return nil
	}
	old, err := m.serviceTemplate(ctx, service)
	if err != nil {
		return err
	}
	service.TemplateSourceSHA256 = old.SourceSHA256
	config, err := decodeServiceConfiguration(service.ConfigurationJSON)
	if err != nil {
		return err
	}
	previous, err := m.serviceSecretDocument(service.ServiceID)
	if err != nil {
		return err
	}
	values := map[string]string{}
	maps.Copy(values, config.Parameters)
	maps.Copy(values, previous.Parameters)
	maps.Copy(values, req.UpdateParameters)
	for key, value := range values {
		if value == "" && !slices.ContainsFunc(plan.Release.Spec.Parameters, func(param TemplateParameter) bool { return param.Name == key }) {
			delete(values, key)
		}
	}
	validated, secretParams, err := resolveTemplateInputs(plan.Release.Spec, values, accepted)
	if err != nil {
		return err
	}
	secrets := previous
	secrets.Parameters = secretParams
	config.Parameters, config.AcceptedNoticeRevisions = validated.Parameters, validated.AcceptedNoticeRevisions
	target := *service
	target.TemplateSourceSHA256 = source.Template.SourceSHA256
	target.RuntimeIdentity, target.ArtifactReference = "", ""
	target.ConfigurationRevision++
	target.ConfigurationJSON, target.ConfigurationSHA256, err = canonicalServiceConfiguration(config)
	if err != nil {
		return err
	}
	target.ReleaseIdentityJSON, target.ReleaseIdentitySHA256, err = canonicalReleaseIdentity(plan.Plan.TargetRelease)
	if err != nil {
		return err
	}
	def, err := m.resolveRuntimeDefinitionWithTemplate(ctx, &target, &source.Template)
	if err != nil {
		return err
	}
	runtime, err := resolveRuntimeInputsWithSecrets(&target, def, secrets)
	if err != nil {
		return err
	}
	runtime.applyTo(&target)
	target.RuntimeSpecSHA256 = runtime.RuntimeSpecSHA256
	retained, err := m.stageSourceVersion(ctx, *source.Template.GitSource, source.Files)
	if err != nil {
		return err
	}
	if err = m.registry.RetainTemplateSourceVersion(ctx, *retained); err != nil {
		return err
	}
	next := &sourceUpdateTarget{Service: target, Runtime: runtime}
	if !maps.Equal(secrets.Parameters, previous.Parameters) {
		next.Secrets = &secrets
	}
	plan.Release.SourceTarget = next
	return nil
}
