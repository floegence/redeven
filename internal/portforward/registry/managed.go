package registry

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"strings"
	"time"
)

var (
	ErrManagedServiceRuntimeChanged = errors.New("managed web service launch changed during observation")
	ErrManagedServiceNotFound       = errors.New("managed web service not found")
	ErrManagedForward               = errors.New("managed port forward can only be removed by uninstalling its service")
	ErrManagedTemplateNotFound      = errors.New("managed web service template not found")
	ErrManagedTemplateNameConflict  = errors.New("managed web service template name already exists")
	ErrManagedTemplateInUse         = errors.New("managed web service template has an installed service")
)

type ManagedTemplate struct {
	TemplateID            string `json:"template_id"`
	Name                  string `json:"name"`
	Description           string `json:"description"`
	Source                string `json:"source"`
	Deployment            string `json:"deployment"`
	Revision              int64  `json:"revision"`
	SpecJSON              string `json:"-"`
	SpecSHA256            string `json:"spec_sha256"`
	DerivedFromTemplateID string `json:"derived_from_template_id,omitempty"`
	DerivedFromRevision   int64  `json:"derived_from_revision,omitempty"`
	ServiceFamilyID       string `json:"service_family_id"`
	CreatedAtUnixMs       int64  `json:"created_at_unix_ms"`
	UpdatedAtUnixMs       int64  `json:"updated_at_unix_ms"`
}

type ManagedTemplateRequest struct {
	RequestID          string
	RequestFingerprint string
	TemplateID         string
	Action             string
	CreatedAtUnixMs    int64
}

type ManagedService struct {
	// TemplateSourceSHA256 is an internal immutable source override for a
	// journaled target or a passive settings preview; it is never client input.
	TemplateSourceSHA256  string `json:"-"`
	ManagementState       string `json:"management_state"`
	ArchivedForwardJSON   string `json:"-"`
	ServiceID             string `json:"service_id"`
	TemplateID            string `json:"template_id"`
	WorkspacePath         string `json:"workspace_path"`
	WorkspaceOwnership    string `json:"workspace_ownership"`
	ConfigurationJSON     string `json:"-"`
	ConfigurationRevision int64  `json:"configuration_revision"`
	ConfigurationSHA256   string `json:"configuration_sha256"`
	ReleaseIdentityJSON   string `json:"-"`
	ReleaseIdentitySHA256 string `json:"release_identity_sha256"`
	RuntimeBindingJSON    string `json:"-"`
	RuntimeBindingSHA256  string `json:"runtime_binding_sha256"`
	DesiredState          string `json:"desired_state"`
	ObservedState         string `json:"observed_state"`
	ForwardID             string `json:"forward_id"`
	RuntimeIdentity       string `json:"runtime_identity,omitempty"`
	RuntimeSpecSHA256     string `json:"runtime_spec_sha256,omitempty"`
	RuntimeManifestJSON   string `json:"-"`
	RuntimePort           int    `json:"runtime_port,omitempty"`
	ArtifactReference     string `json:"artifact_reference,omitempty"`
	LastErrorCode         string `json:"last_error_code,omitempty"`
	LastErrorMessage      string `json:"last_error_message,omitempty"`
	CreatedAtUnixMs       int64  `json:"created_at_unix_ms"`
	UpdatedAtUnixMs       int64  `json:"updated_at_unix_ms"`
}

type ManagedOperation struct {
	OperationID        string                          `json:"operation_id"`
	ServiceID          string                          `json:"service_id"`
	RequestID          string                          `json:"request_id"`
	RequestFingerprint string                          `json:"-"`
	RetryOfOperationID string                          `json:"retry_of_operation_id,omitempty"`
	Action             string                          `json:"action"`
	DeleteData         bool                            `json:"delete_data,omitempty"`
	DeleteWorkspace    bool                            `json:"delete_workspace,omitempty"`
	State              string                          `json:"state"`
	Stage              string                          `json:"stage"`
	ProgressCurrent    int64                           `json:"progress_current"`
	ProgressTotal      int64                           `json:"progress_total"`
	ProgressDetail     *ManagedOperationProgressDetail `json:"progress_detail,omitempty"`
	CancelRequested    bool                            `json:"cancel_requested"`
	ErrorCode          string                          `json:"error_code,omitempty"`
	ErrorMessage       string                          `json:"error_message,omitempty"`
	CreatedAtUnixMs    int64                           `json:"created_at_unix_ms"`
	UpdatedAtUnixMs    int64                           `json:"updated_at_unix_ms"`
	FinishedAtUnixMs   int64                           `json:"finished_at_unix_ms,omitempty"`
}

const ManagedOperationProgressDetailSchemaVersion = 2

const emptyManagedOperationProgressDetailJSON = `{"schema_version":2}`

const managedOperationSelectColumns = "operation_id,service_id,request_id,request_fingerprint,retry_of_operation_id,action,delete_data,delete_workspace,state,stage,progress_current,progress_total,cancel_requested,error_code,error_message,created_at_unix_ms,updated_at_unix_ms,finished_at_unix_ms,progress_detail_json"

type ManagedOperationProgressDetail struct {
	UpdateFailure        *ManagedUpdateFailure             `json:"update_failure,omitempty"`
	SchemaVersion        int                               `json:"schema_version"`
	StageStartedAtUnixMs int64                             `json:"stage_started_at_unix_ms,omitempty"`
	UpdatedAtUnixMs      int64                             `json:"updated_at_unix_ms,omitempty"`
	Transfer             *ManagedOperationTransferProgress `json:"transfer,omitempty"`
	Commands             []ManagedOperationCommand         `json:"commands,omitempty"`
	Output               []ManagedOperationOutputLine      `json:"output,omitempty"`
	OutputTruncated      bool                              `json:"output_truncated,omitempty"`
}

type ManagedUpdateFailure struct {
	TargetVersion   string `json:"target_version"`
	PreviousVersion string `json:"previous_version"`
	Stage           string `json:"stage"`
	CauseCode       string `json:"cause_code"`
	ExitCode        *int   `json:"exit_code,omitempty"`
	Recovery        string `json:"recovery"`
	RecoveryCode    string `json:"recovery_code,omitempty"`
}

type ManagedOperationCommand struct {
	CommandID        string `json:"command_id"`
	Display          string `json:"display"`
	State            string `json:"state"`
	StartedAtUnixMs  int64  `json:"started_at_unix_ms,omitempty"`
	FinishedAtUnixMs int64  `json:"finished_at_unix_ms,omitempty"`
}

type ManagedOperationOutputLine struct {
	Sequence  int64  `json:"sequence"`
	CommandID string `json:"command_id"`
	Stream    string `json:"stream"`
	Text      string `json:"text"`
}

type ManagedOperationTransferProgress struct {
	Phase             string `json:"phase,omitempty"`
	ArtifactReference string `json:"artifact_reference,omitempty"`
	ArtifactIndex     int64  `json:"artifact_index,omitempty"`
	ArtifactTotal     int64  `json:"artifact_total,omitempty"`
	DownloadedBytes   int64  `json:"downloaded_bytes,omitempty"`
	TotalBytes        int64  `json:"total_bytes,omitempty"`
	BytesPerSecond    int64  `json:"bytes_per_second,omitempty"`
	CompletedLayers   int64  `json:"completed_layers,omitempty"`
	TotalLayers       int64  `json:"total_layers,omitempty"`
}

func canonicalManagedOperationProgressDetail(detail ManagedOperationProgressDetail) (ManagedOperationProgressDetail, string, error) {
	if detail.SchemaVersion == 0 {
		detail.SchemaVersion = ManagedOperationProgressDetailSchemaVersion
	}
	if detail.SchemaVersion != ManagedOperationProgressDetailSchemaVersion {
		return ManagedOperationProgressDetail{}, "", fmt.Errorf("unsupported schema_version %d", detail.SchemaVersion)
	}
	if detail.StageStartedAtUnixMs < 0 || detail.UpdatedAtUnixMs < 0 {
		return ManagedOperationProgressDetail{}, "", errors.New("progress detail timestamps must not be negative")
	}
	if failure := detail.UpdateFailure; failure != nil {
		if !validProgressText(failure.TargetVersion, 256) || !validProgressText(failure.PreviousVersion, 256) || !validProgressText(failure.Stage, 128) || !validProgressText(failure.CauseCode, 128) || (failure.ExitCode != nil && (*failure.ExitCode < 0 || *failure.ExitCode > 255)) {
			return ManagedOperationProgressDetail{}, "", errors.New("invalid update failure detail")
		}
		switch failure.Recovery {
		case "unchanged", "restored", "stopped", "unconfirmed":
			if failure.RecoveryCode != "" {
				return ManagedOperationProgressDetail{}, "", errors.New("unexpected update recovery error")
			}
		case "failed":
			if !validProgressText(failure.RecoveryCode, 128) {
				return ManagedOperationProgressDetail{}, "", errors.New("invalid update recovery error")
			}
		default:
			return ManagedOperationProgressDetail{}, "", errors.New("invalid update recovery outcome")
		}
	}
	if transfer := detail.Transfer; transfer != nil {
		if transfer.ArtifactIndex < 0 || transfer.ArtifactTotal < 0 || transfer.DownloadedBytes < 0 || transfer.TotalBytes < 0 || transfer.BytesPerSecond < 0 || transfer.CompletedLayers < 0 || transfer.TotalLayers < 0 {
			return ManagedOperationProgressDetail{}, "", errors.New("transfer progress values must not be negative")
		}
		if transfer.ArtifactTotal > 0 && transfer.ArtifactIndex > transfer.ArtifactTotal {
			return ManagedOperationProgressDetail{}, "", errors.New("transfer artifact index exceeds artifact total")
		}
		if transfer.TotalBytes > 0 && transfer.DownloadedBytes > transfer.TotalBytes {
			transfer.DownloadedBytes = transfer.TotalBytes
		}
		if transfer.TotalLayers > 0 && transfer.CompletedLayers > transfer.TotalLayers {
			transfer.CompletedLayers = transfer.TotalLayers
		}
	}
	if len(detail.Commands) > 64 || len(detail.Output) > 400 {
		return ManagedOperationProgressDetail{}, "", errors.New("operation command or output limit exceeded")
	}
	commandIDs := make(map[string]struct{}, len(detail.Commands))
	for _, command := range detail.Commands {
		if !validProgressText(command.CommandID, 128) || !validProgressText(command.Display, 4096) || command.StartedAtUnixMs < 0 || command.FinishedAtUnixMs < 0 {
			return ManagedOperationProgressDetail{}, "", errors.New("operation command is invalid")
		}
		switch command.State {
		case "running", "succeeded", "failed", "cancelled":
		default:
			return ManagedOperationProgressDetail{}, "", errors.New("operation command state is invalid")
		}
		if _, duplicate := commandIDs[command.CommandID]; duplicate {
			return ManagedOperationProgressDetail{}, "", errors.New("operation command id is duplicated")
		}
		commandIDs[command.CommandID] = struct{}{}
	}
	var outputBytes int
	var previousSequence int64
	for _, line := range detail.Output {
		if line.Sequence <= previousSequence || !validProgressText(line.CommandID, 128) || !validProgressText(line.Text, 4096) {
			return ManagedOperationProgressDetail{}, "", errors.New("operation output line is invalid")
		}
		if _, ok := commandIDs[line.CommandID]; !ok {
			return ManagedOperationProgressDetail{}, "", errors.New("operation output command is unknown")
		}
		if line.Stream != "stdout" && line.Stream != "stderr" {
			return ManagedOperationProgressDetail{}, "", errors.New("operation output stream is invalid")
		}
		previousSequence = line.Sequence
		outputBytes += len(line.Text)
	}
	if outputBytes > 128*1024 {
		return ManagedOperationProgressDetail{}, "", errors.New("operation output byte limit exceeded")
	}
	raw, err := json.Marshal(detail)
	if err != nil {
		return ManagedOperationProgressDetail{}, "", err
	}
	return detail, string(raw), nil
}

func validProgressText(value string, maxBytes int) bool {
	value = strings.TrimSpace(value)
	return value != "" && len(value) <= maxBytes && !strings.ContainsAny(value, "\x00\r\n")
}

func decodeManagedOperationProgressDetail(raw string) (ManagedOperationProgressDetail, string, error) {
	return decodeManagedOperationProgressDetailVersion(raw, ManagedOperationProgressDetailSchemaVersion)
}

func decodeManagedOperationProgressDetailVersion(raw string, schemaVersion int) (ManagedOperationProgressDetail, string, error) {
	if strings.TrimSpace(raw) == "" {
		return ManagedOperationProgressDetail{}, "", errors.New("progress detail must not be empty")
	}
	decoder := json.NewDecoder(strings.NewReader(strings.TrimSpace(raw)))
	decoder.DisallowUnknownFields()
	detail := ManagedOperationProgressDetail{}
	if err := decoder.Decode(&detail); err != nil {
		return ManagedOperationProgressDetail{}, "", err
	}
	if detail.SchemaVersion != schemaVersion {
		return ManagedOperationProgressDetail{}, "", fmt.Errorf("unsupported schema_version %d", detail.SchemaVersion)
	}
	if err := decoder.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		if err == nil {
			return ManagedOperationProgressDetail{}, "", errors.New("progress detail contains multiple JSON values")
		}
		return ManagedOperationProgressDetail{}, "", err
	}
	if schemaVersion == 1 {
		return detail, strings.TrimSpace(raw), nil
	}
	return canonicalManagedOperationProgressDetail(detail)
}

type ManagedServicePatch struct {
	TemplateSourceSHA256  string
	ConfigurationJSON     *string
	ConfigurationRevision *int64
	ConfigurationSHA256   *string
	ReleaseIdentityJSON   *string
	ReleaseIdentitySHA256 *string
	RuntimeBindingJSON    *string
	RuntimeBindingSHA256  *string
	WorkspaceOwnership    *string
	DesiredState          *string
	ObservedState         *string
	RuntimeIdentity       *string
	RuntimeSpecSHA256     *string
	RuntimePort           *int
	ArtifactReference     *string
	RuntimeManifestJSON   *string
	LastErrorCode         *string
	LastErrorMessage      *string
}

const managedServiceSelectColumns = "service_id,template_id,workspace_path,workspace_ownership,configuration_json,configuration_revision,configuration_sha256,release_identity_json,release_identity_sha256,runtime_binding_json,runtime_binding_sha256,desired_state,observed_state,COALESCE(forward_id,''),runtime_identity,runtime_spec_sha256,runtime_manifest_json,runtime_port,artifact_reference,last_error_code,last_error_message,created_at_unix_ms,updated_at_unix_ms,management_state,archived_forward_json"

type ManagedServiceResource struct {
	StableIdentity  string `json:"stable_identity,omitempty"`
	Ownership       string `json:"ownership"`
	ServiceID       string `json:"service_id"`
	ResourceID      string `json:"resource_id"`
	Kind            string `json:"kind"`
	EngineIdentity  string `json:"engine_identity"`
	CreatedAtUnixMs int64  `json:"created_at_unix_ms"`
}

func (r *Registry) ListManagedTemplates(ctx context.Context) ([]ManagedTemplate, error) {
	if r == nil || r.db == nil {
		return nil, errors.New("registry not initialized")
	}
	rows, err := r.db.QueryContext(nonNilContext(ctx), `SELECT template_id,name,description,source,deployment,revision,spec_json,spec_sha256,derived_from_template_id,derived_from_revision,service_family_id,created_at_unix_ms,updated_at_unix_ms FROM managed_web_service_templates ORDER BY lower(name), template_id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ManagedTemplate{}
	for rows.Next() {
		var value ManagedTemplate
		if err := scanManagedTemplate(rows, &value); err != nil {
			return nil, err
		}
		out = append(out, value)
	}
	return out, rows.Err()
}

func (r *Registry) GetManagedTemplate(ctx context.Context, templateID string) (*ManagedTemplate, error) {
	if r == nil || r.db == nil {
		return nil, errors.New("registry not initialized")
	}
	value := ManagedTemplate{}
	err := scanManagedTemplate(r.db.QueryRowContext(nonNilContext(ctx), `SELECT template_id,name,description,source,deployment,revision,spec_json,spec_sha256,derived_from_template_id,derived_from_revision,service_family_id,created_at_unix_ms,updated_at_unix_ms FROM managed_web_service_templates WHERE template_id=?`, strings.TrimSpace(templateID)), &value)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &value, nil
}

func scanManagedTemplate(row rowScanner, value *ManagedTemplate) error {
	return row.Scan(&value.TemplateID, &value.Name, &value.Description, &value.Source, &value.Deployment, &value.Revision, &value.SpecJSON, &value.SpecSHA256, &value.DerivedFromTemplateID, &value.DerivedFromRevision, &value.ServiceFamilyID, &value.CreatedAtUnixMs, &value.UpdatedAtUnixMs)
}

func (r *Registry) CreateManagedTemplate(ctx context.Context, value ManagedTemplate) error {
	return r.createManagedTemplate(ctx, value, nil, nil)
}

func (r *Registry) CreateManagedTemplateWithRequest(ctx context.Context, value ManagedTemplate, request ManagedTemplateRequest) error {
	return r.createManagedTemplate(ctx, value, &request, nil)
}

func (r *Registry) createManagedTemplate(ctx context.Context, value ManagedTemplate, request *ManagedTemplateRequest, base *ManagedTemplateSource) error {
	if r == nil || r.db == nil {
		return errors.New("registry not initialized")
	}
	now := time.Now().UnixMilli()
	if value.CreatedAtUnixMs <= 0 {
		value.CreatedAtUnixMs = now
	}
	if value.UpdatedAtUnixMs <= 0 {
		value.UpdatedAtUnixMs = value.CreatedAtUnixMs
	}
	tx, err := r.db.BeginTx(nonNilContext(ctx), nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	var count int
	if err := tx.QueryRow(`SELECT COUNT(1) FROM managed_web_service_templates WHERE lower(name)=lower(?)`, strings.TrimSpace(value.Name)).Scan(&count); err != nil {
		return err
	}
	if count != 0 {
		return ErrManagedTemplateNameConflict
	}
	_, err = tx.Exec(`INSERT INTO managed_web_service_templates(template_id,name,description,source,deployment,revision,spec_json,spec_sha256,derived_from_template_id,derived_from_revision,service_family_id,created_at_unix_ms,updated_at_unix_ms) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`, value.TemplateID, value.Name, value.Description, value.Source, value.Deployment, value.Revision, value.SpecJSON, value.SpecSHA256, value.DerivedFromTemplateID, value.DerivedFromRevision, value.ServiceFamilyID, value.CreatedAtUnixMs, value.UpdatedAtUnixMs)
	if err != nil {
		return err
	}
	if base != nil {
		if err := retainSourceVersion(tx, *base); err != nil {
			return err
		}
		if _, err := tx.Exec(`INSERT INTO managed_web_service_template_bases(template_id,source_template_id,sha256) VALUES(?,?,?)`, value.TemplateID, base.TemplateID, base.SHA256); err != nil {
			return err
		}
	}
	if request != nil {
		created := request.CreatedAtUnixMs
		if created <= 0 {
			created = now
		}
		if _, err := tx.Exec(`INSERT INTO managed_web_service_template_requests(request_id,request_fingerprint,template_id,action,created_at_unix_ms) VALUES(?,?,?,?,?)`, strings.TrimSpace(request.RequestID), request.RequestFingerprint, value.TemplateID, request.Action, created); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (r *Registry) GetManagedTemplateRequest(ctx context.Context, requestID string) (*ManagedTemplateRequest, error) {
	if r == nil || r.db == nil {
		return nil, errors.New("registry not initialized")
	}
	value := ManagedTemplateRequest{}
	err := r.db.QueryRowContext(nonNilContext(ctx), `SELECT request_id,request_fingerprint,template_id,action,created_at_unix_ms FROM managed_web_service_template_requests WHERE request_id=?`, strings.TrimSpace(requestID)).Scan(&value.RequestID, &value.RequestFingerprint, &value.TemplateID, &value.Action, &value.CreatedAtUnixMs)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &value, nil
}

func (r *Registry) UpdateManagedTemplate(ctx context.Context, value ManagedTemplate) error {
	if r == nil || r.db == nil {
		return errors.New("registry not initialized")
	}
	tx, err := r.db.BeginTx(nonNilContext(ctx), nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	var count int
	if err := tx.QueryRow(`SELECT COUNT(1) FROM managed_web_service_templates WHERE lower(name)=lower(?) AND template_id<>?`, strings.TrimSpace(value.Name), strings.TrimSpace(value.TemplateID)).Scan(&count); err != nil {
		return err
	}
	if count != 0 {
		return ErrManagedTemplateNameConflict
	}
	result, err := tx.Exec(`UPDATE managed_web_service_templates SET name=?,description=?,deployment=?,revision=?,spec_json=?,spec_sha256=?,derived_from_template_id=?,derived_from_revision=?,updated_at_unix_ms=? WHERE template_id=?`, value.Name, value.Description, value.Deployment, value.Revision, value.SpecJSON, value.SpecSHA256, value.DerivedFromTemplateID, value.DerivedFromRevision, time.Now().UnixMilli(), strings.TrimSpace(value.TemplateID))
	if err != nil {
		return err
	}
	if affected, err := result.RowsAffected(); err != nil {
		return err
	} else if affected != 1 {
		return ErrManagedTemplateNotFound
	}
	return tx.Commit()
}

func (r *Registry) DeleteManagedTemplate(ctx context.Context, templateID string) error {
	if r == nil || r.db == nil {
		return errors.New("registry not initialized")
	}
	tx, err := r.db.BeginTx(nonNilContext(ctx), nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	var count int
	if err := tx.QueryRow(`SELECT COUNT(1) FROM managed_web_services WHERE template_id=?`, strings.TrimSpace(templateID)).Scan(&count); err != nil {
		return err
	}
	if count != 0 {
		return ErrManagedTemplateInUse
	}
	result, err := tx.Exec(`DELETE FROM managed_web_service_templates WHERE template_id=?`, strings.TrimSpace(templateID))
	if err != nil {
		return err
	}
	if affected, err := result.RowsAffected(); err != nil {
		return err
	} else if affected != 1 {
		return ErrManagedTemplateNotFound
	}
	return tx.Commit()
}

func (r *Registry) ListManagedServices(ctx context.Context) ([]ManagedService, error) {
	if r == nil || r.db == nil {
		return nil, errors.New("registry not initialized")
	}
	rows, err := r.db.QueryContext(nonNilContext(ctx), `SELECT `+managedServiceSelectColumns+` FROM managed_web_services ORDER BY created_at_unix_ms ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []ManagedService
	for rows.Next() {
		var value ManagedService
		if err := scanManagedService(rows, &value); err != nil {
			return nil, err
		}
		out = append(out, value)
	}
	return out, rows.Err()
}

func (r *Registry) GetManagedService(ctx context.Context, serviceID string) (*ManagedService, error) {
	if r == nil || r.db == nil {
		return nil, errors.New("registry not initialized")
	}
	value := ManagedService{}
	err := scanManagedService(r.db.QueryRowContext(nonNilContext(ctx), `SELECT `+managedServiceSelectColumns+` FROM managed_web_services WHERE service_id = ?`, strings.TrimSpace(serviceID)), &value)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &value, nil
}

type rowScanner interface{ Scan(dest ...any) error }

func scanManagedService(row rowScanner, value *ManagedService) error {
	return row.Scan(&value.ServiceID, &value.TemplateID, &value.WorkspacePath, &value.WorkspaceOwnership, &value.ConfigurationJSON, &value.ConfigurationRevision, &value.ConfigurationSHA256, &value.ReleaseIdentityJSON, &value.ReleaseIdentitySHA256, &value.RuntimeBindingJSON, &value.RuntimeBindingSHA256, &value.DesiredState, &value.ObservedState, &value.ForwardID, &value.RuntimeIdentity, &value.RuntimeSpecSHA256, &value.RuntimeManifestJSON, &value.RuntimePort, &value.ArtifactReference, &value.LastErrorCode, &value.LastErrorMessage, &value.CreatedAtUnixMs, &value.UpdatedAtUnixMs, &value.ManagementState, &value.ArchivedForwardJSON)
}

func (r *Registry) CreateManagedService(ctx context.Context, service ManagedService, forward Forward) error {
	return r.createManagedService(ctx, service, forward, nil)
}

// CreateManagedServiceWithOperation persists the service, its protected
// forward, and the first lifecycle operation as one unit. This prevents an
// interrupted install request from leaving an instance with no operation that
// the user can inspect or retry.
func (r *Registry) CreateManagedServiceWithOperation(ctx context.Context, service ManagedService, forward Forward, operation ManagedOperation) error {
	return r.createManagedService(ctx, service, forward, &operation)
}

// CreateManagedServiceFromSource commits the reviewed source, instance binding,
// forward, and operation receipt in the same transaction.
func (r *Registry) CreateManagedServiceFromSource(ctx context.Context, service ManagedService, forward Forward, operation ManagedOperation, source ManagedTemplateSource, expected string) error {
	return r.createManagedService(ctx, service, forward, &operation, &sourceInstall{source, expected})
}

type sourceInstall struct {
	source   ManagedTemplateSource
	expected string
}

func (r *Registry) createManagedService(ctx context.Context, service ManagedService, forward Forward, operation *ManagedOperation, sources ...*sourceInstall) error {
	if r == nil || r.db == nil {
		return errors.New("registry not initialized")
	}
	now := time.Now().UnixMilli()
	if service.CreatedAtUnixMs <= 0 {
		service.CreatedAtUnixMs = now
	}
	if service.UpdatedAtUnixMs <= 0 {
		service.UpdatedAtUnixMs = service.CreatedAtUnixMs
	}
	if service.ConfigurationRevision <= 0 {
		service.ConfigurationRevision = 1
	}
	if strings.TrimSpace(service.ConfigurationJSON) == "" || strings.TrimSpace(service.ConfigurationJSON) == "{}" {
		service.ConfigurationJSON = `{"schema_version":2}`
	}
	if strings.TrimSpace(service.ConfigurationSHA256) == "" {
		digest := sha256.Sum256([]byte(service.ConfigurationJSON))
		service.ConfigurationSHA256 = hex.EncodeToString(digest[:])
	}
	if strings.TrimSpace(service.ReleaseIdentityJSON) == "" {
		service.ReleaseIdentityJSON = `{"schema_version":1,"kind":"none"}`
	}
	if strings.TrimSpace(service.ReleaseIdentitySHA256) == "" {
		digest := sha256.Sum256([]byte(service.ReleaseIdentityJSON))
		service.ReleaseIdentitySHA256 = hex.EncodeToString(digest[:])
	}
	if strings.TrimSpace(service.RuntimeBindingJSON) == "" || len(strings.TrimSpace(service.RuntimeBindingSHA256)) != 64 {
		return errors.New("invalid managed service runtime binding identity")
	}
	if service.WorkspaceOwnership != "pending" && service.WorkspaceOwnership != "redeven_created" && service.WorkspaceOwnership != "user_selected" {
		return errors.New("invalid managed service workspace ownership")
	}
	if forward.CreatedAtUnixMs <= 0 {
		forward.CreatedAtUnixMs = now
	}
	if forward.UpdatedAtUnixMs <= 0 {
		forward.UpdatedAtUnixMs = forward.CreatedAtUnixMs
	}
	operationProgressDetailJSON := emptyManagedOperationProgressDetailJSON
	if operation != nil {
		if operation.CreatedAtUnixMs <= 0 {
			operation.CreatedAtUnixMs = now
		}
		if operation.UpdatedAtUnixMs <= 0 {
			operation.UpdatedAtUnixMs = operation.CreatedAtUnixMs
		}
		if operation.ProgressDetail != nil {
			detail, raw, detailErr := canonicalManagedOperationProgressDetail(*operation.ProgressDetail)
			if detailErr != nil {
				return detailErr
			}
			operation.ProgressDetail, operationProgressDetailJSON = &detail, raw
		}
	}
	tx, err := r.db.BeginTx(nonNilContext(ctx), nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if len(sources) > 0 && sources[0] != nil {
		source := sources[0]
		if source.source.TemplateID != service.TemplateID {
			return ErrManagedTemplateSourceChanged
		}
		if err := commitTemplateSource(tx, source.source, source.expected); err != nil {
			return err
		}
	}
	forward.AccessMode, err = normalizedAccessMode(forward.AccessMode)
	if err != nil {
		return err
	}
	if _, err = tx.Exec(`INSERT INTO port_forwards(forward_id,target_url,name,description,health_path,insecure_skip_verify,created_at_unix_ms,updated_at_unix_ms,last_opened_at_unix_ms,access_mode) VALUES(?,?,?,?,?,?,?,?,?,?)`, forward.ForwardID, forward.TargetURL, forward.Name, forward.Description, forward.HealthPath, boolToInt(forward.InsecureSkipVerify), forward.CreatedAtUnixMs, forward.UpdatedAtUnixMs, forward.LastOpenedAtUnixMs, forward.AccessMode); err != nil {
		return err
	}
	if _, err = tx.Exec(`INSERT INTO managed_web_services(service_id,template_id,workspace_path,workspace_ownership,configuration_json,configuration_revision,configuration_sha256,release_identity_json,release_identity_sha256,runtime_binding_json,runtime_binding_sha256,desired_state,observed_state,forward_id,runtime_identity,runtime_spec_sha256,runtime_manifest_json,runtime_port,artifact_reference,last_error_code,last_error_message,created_at_unix_ms,updated_at_unix_ms) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, service.ServiceID, service.TemplateID, service.WorkspacePath, service.WorkspaceOwnership, service.ConfigurationJSON, service.ConfigurationRevision, service.ConfigurationSHA256, service.ReleaseIdentityJSON, service.ReleaseIdentitySHA256, service.RuntimeBindingJSON, service.RuntimeBindingSHA256, service.DesiredState, service.ObservedState, service.ForwardID, service.RuntimeIdentity, service.RuntimeSpecSHA256, service.RuntimeManifestJSON, service.RuntimePort, service.ArtifactReference, service.LastErrorCode, service.LastErrorMessage, service.CreatedAtUnixMs, service.UpdatedAtUnixMs); err != nil {
		return err
	}
	if operation != nil {
		if _, err = tx.Exec(`INSERT INTO managed_web_service_operations(operation_id,service_id,request_id,request_fingerprint,retry_of_operation_id,action,delete_data,delete_workspace,state,stage,progress_current,progress_total,cancel_requested,error_code,error_message,created_at_unix_ms,updated_at_unix_ms,finished_at_unix_ms,progress_detail_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, operation.OperationID, operation.ServiceID, operation.RequestID, operation.RequestFingerprint, operation.RetryOfOperationID, operation.Action, boolToInt(operation.DeleteData), boolToInt(operation.DeleteWorkspace), operation.State, operation.Stage, operation.ProgressCurrent, operation.ProgressTotal, boolToInt(operation.CancelRequested), operation.ErrorCode, operation.ErrorMessage, operation.CreatedAtUnixMs, operation.UpdatedAtUnixMs, operation.FinishedAtUnixMs, operationProgressDetailJSON); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (r *Registry) UpdateManagedService(ctx context.Context, serviceID string, patch ManagedServicePatch) error {
	return r.updateManagedService(ctx, serviceID, patch, nil)
}

// UpdateManagedServiceIfRuntimeMatches prevents an older observation or identity
// upgrade from overwriting a launch committed by a concurrent user operation.
func (r *Registry) UpdateManagedServiceIfRuntimeMatches(ctx context.Context, serviceID, identity, digest string, patch ManagedServicePatch) error {
	return r.updateManagedService(ctx, serviceID, patch, &[2]string{identity, digest})
}

func (r *Registry) UpdateManagedServiceObservation(ctx context.Context, service ManagedService, patch ManagedServicePatch) error {
	if service.ManagementState == "" {
		service.ManagementState = "active"
	}
	return r.updateManagedService(ctx, service.ServiceID, patch, &[2]string{service.RuntimeIdentity, service.RuntimeSpecSHA256}, service)
}

func (r *Registry) updateManagedService(ctx context.Context, serviceID string, patch ManagedServicePatch, expected *[2]string, observations ...ManagedService) error {
	if r == nil || r.db == nil {
		return errors.New("registry not initialized")
	}
	sets, args := []string{}, []any{}
	add := func(column string, value any) { sets = append(sets, column+" = ?"); args = append(args, value) }
	if patch.ConfigurationJSON != nil {
		add("configuration_json", strings.TrimSpace(*patch.ConfigurationJSON))
	}
	if patch.ConfigurationRevision != nil {
		add("configuration_revision", *patch.ConfigurationRevision)
	}
	if patch.ConfigurationSHA256 != nil {
		add("configuration_sha256", strings.TrimSpace(*patch.ConfigurationSHA256))
	}
	if patch.ReleaseIdentityJSON != nil {
		add("release_identity_json", strings.TrimSpace(*patch.ReleaseIdentityJSON))
	}
	if patch.ReleaseIdentitySHA256 != nil {
		add("release_identity_sha256", strings.TrimSpace(*patch.ReleaseIdentitySHA256))
	}
	if patch.RuntimeBindingJSON != nil {
		add("runtime_binding_json", strings.TrimSpace(*patch.RuntimeBindingJSON))
	}
	if patch.RuntimeBindingSHA256 != nil {
		add("runtime_binding_sha256", strings.TrimSpace(*patch.RuntimeBindingSHA256))
	}
	if patch.WorkspaceOwnership != nil {
		add("workspace_ownership", strings.TrimSpace(*patch.WorkspaceOwnership))
	}
	if patch.DesiredState != nil {
		add("desired_state", strings.TrimSpace(*patch.DesiredState))
	}
	if patch.ObservedState != nil {
		add("observed_state", strings.TrimSpace(*patch.ObservedState))
	}
	if patch.RuntimeIdentity != nil {
		add("runtime_identity", strings.TrimSpace(*patch.RuntimeIdentity))
	}
	if patch.RuntimeSpecSHA256 != nil {
		add("runtime_spec_sha256", strings.TrimSpace(*patch.RuntimeSpecSHA256))
	}
	if patch.RuntimePort != nil {
		add("runtime_port", *patch.RuntimePort)
	}
	if patch.ArtifactReference != nil {
		add("artifact_reference", strings.TrimSpace(*patch.ArtifactReference))
	}
	if patch.RuntimeManifestJSON != nil {
		add("runtime_manifest_json", strings.TrimSpace(*patch.RuntimeManifestJSON))
	}
	if patch.LastErrorCode != nil {
		add("last_error_code", strings.TrimSpace(*patch.LastErrorCode))
	}
	if patch.LastErrorMessage != nil {
		add("last_error_message", strings.TrimSpace(*patch.LastErrorMessage))
	}
	if len(sets) == 0 {
		return errors.New("no fields to update")
	}
	add("updated_at_unix_ms", time.Now().UnixMilli())
	args = append(args, strings.TrimSpace(serviceID))
	where := " WHERE service_id = ?"
	if expected != nil {
		where += " AND runtime_identity = ? AND runtime_spec_sha256 = ?"
		args = append(args, expected[0], expected[1])
	}
	if len(observations) > 0 {
		old := observations[0]
		where += " AND configuration_revision=? AND management_state=? AND runtime_manifest_json=? AND desired_state=? AND observed_state=?"
		args = append(args, old.ConfigurationRevision, old.ManagementState, old.RuntimeManifestJSON, old.DesiredState, old.ObservedState)
	}
	query := `UPDATE managed_web_services SET ` + strings.Join(sets, ", ") + where
	if patch.TemplateSourceSHA256 != "" {
		tx, err := r.db.BeginTx(nonNilContext(ctx), nil)
		if err != nil {
			return err
		}
		defer tx.Rollback()
		if err := bindServiceSource(tx, serviceID, patch.TemplateSourceSHA256); err != nil {
			return err
		}
		result, err := tx.ExecContext(ctx, query, args...)
		if err != nil {
			return err
		}
		if count, err := result.RowsAffected(); err != nil || count != 1 {
			return ErrManagedServiceRuntimeChanged
		}
		return tx.Commit()
	}
	result, err := r.db.ExecContext(nonNilContext(ctx), query, args...)
	if err != nil {
		return err
	}
	count, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if count == 0 {
		if expected != nil {
			return ErrManagedServiceRuntimeChanged
		}
		return ErrManagedServiceNotFound
	}
	return nil
}

// UpdateManagedServiceConfiguration commits the instance configuration and
// its identity as one compare-and-swap operation. Callers must preflight the
// exact revision they read; stale drawers cannot overwrite a newer change.
func (r *Registry) UpdateManagedServiceConfiguration(ctx context.Context, serviceID string, expectedRevision int64, configurationJSON, configurationSHA256 string) (int64, error) {
	if r == nil || r.db == nil {
		return 0, errors.New("registry not initialized")
	}
	if expectedRevision <= 0 || len(strings.TrimSpace(configurationSHA256)) != 64 {
		return 0, errors.New("invalid managed service configuration identity")
	}
	nextRevision := expectedRevision + 1
	result, err := r.db.ExecContext(nonNilContext(ctx), `UPDATE managed_web_services SET configuration_json=?,configuration_revision=?,configuration_sha256=?,updated_at_unix_ms=? WHERE service_id=? AND configuration_revision=?`, strings.TrimSpace(configurationJSON), nextRevision, strings.TrimSpace(configurationSHA256), time.Now().UnixMilli(), strings.TrimSpace(serviceID), expectedRevision)
	if err != nil {
		return 0, err
	}
	count, err := result.RowsAffected()
	if err != nil {
		return 0, err
	}
	if count != 1 {
		var exists int
		if err := r.db.QueryRowContext(nonNilContext(ctx), `SELECT COUNT(1) FROM managed_web_services WHERE service_id=?`, strings.TrimSpace(serviceID)).Scan(&exists); err != nil {
			return 0, err
		}
		if exists == 0 {
			return 0, ErrManagedServiceNotFound
		}
		return 0, errors.New("managed service configuration revision conflict")
	}
	return nextRevision, nil
}

func (r *Registry) CommitManagedServiceReconfiguration(ctx context.Context, serviceID string, expectedRevision int64, configurationJSON, configurationSHA256, runtimeIdentity, runtimeSpecSHA256, artifactReference, runtimeManifestJSON string, sourceSHA256 ...string) (int64, error) {
	if r == nil || r.db == nil {
		return 0, errors.New("registry not initialized")
	}
	if expectedRevision <= 0 || len(strings.TrimSpace(configurationSHA256)) != 64 {
		return 0, errors.New("invalid managed service configuration identity")
	}
	tx, err := r.db.BeginTx(nonNilContext(ctx), nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	if len(sourceSHA256) > 0 && sourceSHA256[0] != "" {
		if err := bindServiceSource(tx, serviceID, sourceSHA256[0]); err != nil {
			return 0, err
		}
	}
	nextRevision := expectedRevision + 1
	blank := ""
	result, err := tx.ExecContext(nonNilContext(ctx), `UPDATE managed_web_services SET configuration_json=?,configuration_revision=?,configuration_sha256=?,runtime_identity=?,runtime_spec_sha256=?,artifact_reference=?,runtime_manifest_json=?,last_error_code=?,last_error_message=?,updated_at_unix_ms=? WHERE service_id=? AND configuration_revision=?`, strings.TrimSpace(configurationJSON), nextRevision, strings.TrimSpace(configurationSHA256), strings.TrimSpace(runtimeIdentity), strings.TrimSpace(runtimeSpecSHA256), strings.TrimSpace(artifactReference), strings.TrimSpace(runtimeManifestJSON), blank, blank, time.Now().UnixMilli(), strings.TrimSpace(serviceID), expectedRevision)
	if err != nil {
		return 0, err
	}
	count, err := result.RowsAffected()
	if err != nil {
		return 0, err
	}
	if count != 1 {
		return 0, errors.New("managed service configuration revision conflict")
	}
	return nextRevision, tx.Commit()
}

func bindServiceSource(tx *sql.Tx, serviceID, digest string) error {
	result, err := tx.Exec(`INSERT INTO managed_web_service_source_bindings(service_id,template_id,sha256,verified) SELECT s.service_id,s.template_id,v.sha256,1 FROM managed_web_services s JOIN managed_web_service_source_versions v ON v.template_id=s.template_id WHERE s.service_id=? AND v.sha256=? ON CONFLICT(service_id) DO UPDATE SET sha256=excluded.sha256,verified=1`, serviceID, digest)
	if err != nil {
		return err
	}
	if count, err := result.RowsAffected(); err != nil || count != 1 {
		return ErrManagedTemplateSourceChanged
	}
	return nil
}

func (r *Registry) ListManagedServiceResources(ctx context.Context, serviceID string) ([]ManagedServiceResource, error) {
	if r == nil || r.db == nil {
		return nil, errors.New("registry not initialized")
	}
	rows, err := r.db.QueryContext(nonNilContext(ctx), `SELECT service_id,resource_id,kind,engine_identity,created_at_unix_ms,ownership,stable_identity FROM managed_web_service_resources WHERE service_id=? ORDER BY resource_id`, strings.TrimSpace(serviceID))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var result []ManagedServiceResource
	for rows.Next() {
		var value ManagedServiceResource
		if err := rows.Scan(&value.ServiceID, &value.ResourceID, &value.Kind, &value.EngineIdentity, &value.CreatedAtUnixMs, &value.Ownership, &value.StableIdentity); err != nil {
			return nil, err
		}
		result = append(result, value)
	}
	return result, rows.Err()
}

func (r *Registry) PutManagedServiceResource(ctx context.Context, value ManagedServiceResource) error {
	if r == nil || r.db == nil {
		return errors.New("registry not initialized")
	}
	if strings.TrimSpace(value.ServiceID) == "" || strings.TrimSpace(value.ResourceID) == "" || strings.TrimSpace(value.Kind) == "" || strings.TrimSpace(value.EngineIdentity) == "" || value.CreatedAtUnixMs <= 0 {
		return errors.New("invalid managed service resource identity")
	}
	if value.Ownership == "" {
		value.Ownership = "unverified"
	}
	_, err := r.db.ExecContext(nonNilContext(ctx), `INSERT INTO managed_web_service_resources(service_id,resource_id,kind,engine_identity,created_at_unix_ms,ownership,stable_identity) VALUES(?,?,?,?,?,?,?) ON CONFLICT(service_id,resource_id) DO UPDATE SET kind=excluded.kind,engine_identity=excluded.engine_identity,created_at_unix_ms=excluded.created_at_unix_ms,ownership=excluded.ownership,stable_identity=excluded.stable_identity`, value.ServiceID, value.ResourceID, value.Kind, value.EngineIdentity, value.CreatedAtUnixMs, value.Ownership, value.StableIdentity)
	return err
}

func (r *Registry) DeleteManagedServiceResource(ctx context.Context, serviceID, resourceID string) error {
	if r == nil || r.db == nil {
		return errors.New("registry not initialized")
	}
	_, err := r.db.ExecContext(nonNilContext(ctx), `DELETE FROM managed_web_service_resources WHERE service_id=? AND resource_id=?`, strings.TrimSpace(serviceID), strings.TrimSpace(resourceID))
	return err
}

func (r *Registry) DeleteManagedService(ctx context.Context, serviceID string) error {
	if r == nil || r.db == nil {
		return errors.New("registry not initialized")
	}
	tx, err := r.db.BeginTx(nonNilContext(ctx), nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	var forwardID string
	if err := tx.QueryRow(`SELECT COALESCE(forward_id,'') FROM managed_web_services WHERE service_id = ?`, strings.TrimSpace(serviceID)).Scan(&forwardID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrManagedServiceNotFound
		}
		return err
	}
	if _, err := tx.Exec(`DELETE FROM managed_web_services WHERE service_id = ?`, strings.TrimSpace(serviceID)); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM port_forwards WHERE forward_id = ?`, forwardID); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	r.revokeForwardAccess(forwardID)
	return nil
}

func (r *Registry) CompleteManagedServiceUninstall(ctx context.Context, serviceID string, operation ManagedOperation, retainResources ...bool) error {
	if r == nil || r.db == nil {
		return errors.New("registry not initialized")
	}
	tx, err := r.db.BeginTx(nonNilContext(ctx), nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	var forwardID string
	if err := tx.QueryRow(`SELECT COALESCE(forward_id,'') FROM managed_web_services WHERE service_id = ?`, strings.TrimSpace(serviceID)).Scan(&forwardID); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return ErrManagedServiceNotFound
		}
		return err
	}
	operation.UpdatedAtUnixMs = time.Now().UnixMilli()
	progressDetailJSON := emptyManagedOperationProgressDetailJSON
	if operation.ProgressDetail != nil {
		operation.ProgressDetail.UpdatedAtUnixMs = operation.UpdatedAtUnixMs
		detail, raw, detailErr := canonicalManagedOperationProgressDetail(*operation.ProgressDetail)
		if detailErr != nil {
			return detailErr
		}
		operation.ProgressDetail, progressDetailJSON = &detail, raw
	}
	result, err := tx.Exec(`UPDATE managed_web_service_operations SET state=?,stage=?,progress_current=?,progress_total=?,cancel_requested=?,error_code=?,error_message=?,updated_at_unix_ms=?,finished_at_unix_ms=?,progress_detail_json=? WHERE operation_id=? AND service_id=?`, operation.State, operation.Stage, operation.ProgressCurrent, operation.ProgressTotal, boolToInt(operation.CancelRequested), operation.ErrorCode, operation.ErrorMessage, operation.UpdatedAtUnixMs, operation.FinishedAtUnixMs, progressDetailJSON, operation.OperationID, strings.TrimSpace(serviceID))
	if err != nil {
		return err
	}
	if count, err := result.RowsAffected(); err != nil || count != 1 {
		if err != nil {
			return err
		}
		return errors.New("managed web service uninstall operation not found")
	}
	if err := clearManagedOperationOutputBodiesTx(tx, strings.TrimSpace(serviceID)); err != nil {
		return err
	}
	if len(retainResources) > 0 && retainResources[0] {
		var raw string
		err := tx.QueryRow(`SELECT json_object('target_url',target_url,'name',name,'description',description,'health_path',health_path,'access_mode',access_mode,'default_app_path',default_app_path) FROM port_forwards WHERE forward_id=?`, forwardID).Scan(&raw)
		if errors.Is(err, sql.ErrNoRows) {
			err = tx.QueryRow(`SELECT archived_forward_json FROM managed_web_services WHERE service_id=?`, serviceID).Scan(&raw)
		}
		if err != nil {
			return err
		}
		if _, err := tx.Exec(`UPDATE managed_web_services SET management_state='uninstalled',forward_id=NULL,archived_forward_json=?,desired_state='stopped',observed_state='missing',runtime_manifest_json='{}',updated_at_unix_ms=? WHERE service_id=?`, raw, time.Now().UnixMilli(), serviceID); err != nil {
			return err
		}
	} else if _, err := tx.Exec(`DELETE FROM managed_web_services WHERE service_id=?`, serviceID); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM port_forwards WHERE forward_id = ?`, forwardID); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	r.revokeForwardAccess(forwardID)
	return nil
}

func clearManagedOperationOutputBodiesTx(tx *sql.Tx, serviceID string) error {
	rows, err := tx.Query(`SELECT operation_id,progress_detail_json FROM managed_web_service_operations WHERE service_id=? ORDER BY operation_id`, serviceID)
	if err != nil {
		return err
	}
	updates := [][2]string{}
	for rows.Next() {
		var operationID, raw string
		if err := rows.Scan(&operationID, &raw); err != nil {
			_ = rows.Close()
			return err
		}
		detail, _, err := decodeManagedOperationProgressDetail(raw)
		if err != nil {
			_ = rows.Close()
			return fmt.Errorf("managed Web Service operation %s progress detail: %w", operationID, err)
		}
		detail.Output = nil
		detail.OutputTruncated = false
		_, encoded, err := canonicalManagedOperationProgressDetail(detail)
		if err != nil {
			_ = rows.Close()
			return err
		}
		updates = append(updates, [2]string{operationID, encoded})
	}
	if err := rows.Close(); err != nil {
		return err
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, update := range updates {
		if _, err := tx.Exec(`UPDATE managed_web_service_operations SET progress_detail_json=? WHERE operation_id=?`, update[1], update[0]); err != nil {
			return err
		}
	}
	return nil
}

func (r *Registry) CreateManagedOperation(ctx context.Context, operation ManagedOperation) error {
	if r == nil || r.db == nil {
		return errors.New("registry not initialized")
	}
	now := time.Now().UnixMilli()
	if operation.CreatedAtUnixMs <= 0 {
		operation.CreatedAtUnixMs = now
	}
	if operation.UpdatedAtUnixMs <= 0 {
		operation.UpdatedAtUnixMs = operation.CreatedAtUnixMs
	}
	progressDetailJSON := emptyManagedOperationProgressDetailJSON
	if operation.ProgressDetail != nil {
		detail, raw, detailErr := canonicalManagedOperationProgressDetail(*operation.ProgressDetail)
		if detailErr != nil {
			return detailErr
		}
		operation.ProgressDetail, progressDetailJSON = &detail, raw
	}
	_, err := r.db.ExecContext(nonNilContext(ctx), `INSERT INTO managed_web_service_operations(operation_id,service_id,request_id,request_fingerprint,retry_of_operation_id,action,delete_data,delete_workspace,state,stage,progress_current,progress_total,cancel_requested,error_code,error_message,created_at_unix_ms,updated_at_unix_ms,finished_at_unix_ms,progress_detail_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, operation.OperationID, operation.ServiceID, operation.RequestID, operation.RequestFingerprint, operation.RetryOfOperationID, operation.Action, boolToInt(operation.DeleteData), boolToInt(operation.DeleteWorkspace), operation.State, operation.Stage, operation.ProgressCurrent, operation.ProgressTotal, boolToInt(operation.CancelRequested), operation.ErrorCode, operation.ErrorMessage, operation.CreatedAtUnixMs, operation.UpdatedAtUnixMs, operation.FinishedAtUnixMs, progressDetailJSON)
	return err
}

func (r *Registry) GetManagedOperation(ctx context.Context, operationID string) (*ManagedOperation, error) {
	return r.getManagedOperation(ctx, `operation_id`, operationID)
}
func (r *Registry) GetManagedOperationByRequestID(ctx context.Context, requestID string) (*ManagedOperation, error) {
	return r.getManagedOperation(ctx, `request_id`, requestID)
}

func (r *Registry) GetLatestManagedOperation(ctx context.Context, serviceID string) (*ManagedOperation, error) {
	return r.queryManagedOperation(ctx, `SELECT `+managedOperationSelectColumns+` FROM managed_web_service_operations WHERE service_id = ? ORDER BY created_at_unix_ms DESC, operation_id DESC LIMIT 1`, serviceID)
}

func (r *Registry) GetActiveManagedOperation(ctx context.Context, serviceID string) (*ManagedOperation, error) {
	return r.queryManagedOperation(ctx, `SELECT `+managedOperationSelectColumns+` FROM managed_web_service_operations WHERE service_id = ? AND state IN ('pending','running','cancelling') ORDER BY created_at_unix_ms DESC, operation_id DESC LIMIT 1`, serviceID)
}

func (r *Registry) GetLatestManagedOperationFailure(ctx context.Context, serviceID string) (*ManagedOperation, error) {
	return r.queryManagedOperation(ctx, `SELECT `+managedOperationSelectColumns+` FROM managed_web_service_operations WHERE service_id = ? AND error_code <> '' AND state IN ('failed','cancelled','interrupted') ORDER BY finished_at_unix_ms DESC, updated_at_unix_ms DESC, operation_id DESC LIMIT 1`, serviceID)
}

// A historical uninstall is a request to inspect, never evidence that a resource
// was removed. A later successful recreation or start supersedes that request.
func (r *Registry) GetUnresolvedManagedUninstall(ctx context.Context, serviceID string) (*ManagedOperation, error) {
	return r.queryManagedOperation(ctx, `SELECT `+managedOperationSelectColumns+` FROM managed_web_service_operations WHERE service_id=? AND action='uninstall' AND state IN ('failed','cancelled','interrupted') AND created_at_unix_ms >= COALESCE((SELECT MAX(done.created_at_unix_ms) FROM managed_web_service_operations AS done WHERE done.service_id=managed_web_service_operations.service_id AND done.state='succeeded' AND done.action IN ('install','retry_install','start','restart','recover','restore','uninstall')),0) ORDER BY created_at_unix_ms DESC,operation_id DESC LIMIT 1`, serviceID)
}

func (r *Registry) getManagedOperation(ctx context.Context, column, value string) (*ManagedOperation, error) {
	return r.queryManagedOperation(ctx, `SELECT `+managedOperationSelectColumns+` FROM managed_web_service_operations WHERE `+column+` = ?`, value)
}

func (r *Registry) queryManagedOperation(ctx context.Context, query, value string) (*ManagedOperation, error) {
	if r == nil || r.db == nil {
		return nil, errors.New("registry not initialized")
	}
	op := ManagedOperation{}
	var cancel, deleteData, deleteWorkspace int
	var progressDetailJSON sql.NullString
	err := r.db.QueryRowContext(nonNilContext(ctx), query, strings.TrimSpace(value)).Scan(&op.OperationID, &op.ServiceID, &op.RequestID, &op.RequestFingerprint, &op.RetryOfOperationID, &op.Action, &deleteData, &deleteWorkspace, &op.State, &op.Stage, &op.ProgressCurrent, &op.ProgressTotal, &cancel, &op.ErrorCode, &op.ErrorMessage, &op.CreatedAtUnixMs, &op.UpdatedAtUnixMs, &op.FinishedAtUnixMs, &progressDetailJSON)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	op.CancelRequested = cancel != 0
	op.DeleteData = deleteData != 0
	op.DeleteWorkspace = deleteWorkspace != 0
	if !progressDetailJSON.Valid {
		return nil, fmt.Errorf("managed Web Service operation %s progress detail is missing", op.OperationID)
	}
	detail, _, detailErr := decodeManagedOperationProgressDetail(progressDetailJSON.String)
	if detailErr != nil {
		return nil, fmt.Errorf("managed Web Service operation %s progress detail: %w", op.OperationID, detailErr)
	}
	op.ProgressDetail = &detail
	return &op, nil
}

func (r *Registry) HasActiveManagedOperation(ctx context.Context, serviceID string) (bool, error) {
	var count int
	err := r.db.QueryRowContext(nonNilContext(ctx), `SELECT COUNT(1) FROM managed_web_service_operations WHERE service_id = ? AND state IN ('pending','running','cancelling')`, strings.TrimSpace(serviceID)).Scan(&count)
	return count > 0, err
}

func (r *Registry) UpdateManagedOperation(ctx context.Context, op ManagedOperation) error {
	if r == nil || r.db == nil {
		return errors.New("registry not initialized")
	}
	op.UpdatedAtUnixMs = time.Now().UnixMilli()
	progressDetailJSON := emptyManagedOperationProgressDetailJSON
	if op.ProgressDetail != nil {
		op.ProgressDetail.UpdatedAtUnixMs = op.UpdatedAtUnixMs
		detail, raw, detailErr := canonicalManagedOperationProgressDetail(*op.ProgressDetail)
		if detailErr != nil {
			return detailErr
		}
		op.ProgressDetail, progressDetailJSON = &detail, raw
	}
	result, err := r.db.ExecContext(nonNilContext(ctx), `UPDATE managed_web_service_operations SET state=?,stage=?,progress_current=?,progress_total=?,cancel_requested=?,error_code=?,error_message=?,updated_at_unix_ms=?,finished_at_unix_ms=?,progress_detail_json=? WHERE operation_id=?`, op.State, op.Stage, op.ProgressCurrent, op.ProgressTotal, boolToInt(op.CancelRequested), op.ErrorCode, op.ErrorMessage, op.UpdatedAtUnixMs, op.FinishedAtUnixMs, progressDetailJSON, op.OperationID)
	if err != nil {
		return err
	}
	count, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if count == 0 {
		return errors.New("managed web service operation not found")
	}
	return nil
}

// FinalizeManagedOperation commits the terminal operation and its service state
// transition together. Failure diagnostics must never point at an operation
// state that was not committed, or vice versa.
func (r *Registry) FinalizeManagedOperation(ctx context.Context, op ManagedOperation, patch ManagedServicePatch) error {
	if r == nil || r.db == nil {
		return errors.New("registry not initialized")
	}
	if op.FinishedAtUnixMs <= 0 {
		return errors.New("managed web service operation is not terminal")
	}
	op.UpdatedAtUnixMs = time.Now().UnixMilli()
	progressDetailJSON := emptyManagedOperationProgressDetailJSON
	if op.ProgressDetail != nil {
		op.ProgressDetail.UpdatedAtUnixMs = op.UpdatedAtUnixMs
		detail, raw, detailErr := canonicalManagedOperationProgressDetail(*op.ProgressDetail)
		if detailErr != nil {
			return detailErr
		}
		op.ProgressDetail, progressDetailJSON = &detail, raw
	}
	tx, err := r.db.BeginTx(nonNilContext(ctx), nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	result, err := tx.Exec(`UPDATE managed_web_service_operations SET state=?,stage=?,progress_current=?,progress_total=?,cancel_requested=?,error_code=?,error_message=?,updated_at_unix_ms=?,finished_at_unix_ms=?,progress_detail_json=? WHERE operation_id=? AND service_id=?`, op.State, op.Stage, op.ProgressCurrent, op.ProgressTotal, boolToInt(op.CancelRequested), op.ErrorCode, op.ErrorMessage, op.UpdatedAtUnixMs, op.FinishedAtUnixMs, progressDetailJSON, strings.TrimSpace(op.OperationID), strings.TrimSpace(op.ServiceID))
	if err != nil {
		return err
	}
	if count, err := result.RowsAffected(); err != nil || count != 1 {
		if err != nil {
			return err
		}
		return errors.New("managed web service operation not found")
	}
	sets, args := []string{}, []any{}
	add := func(column string, value any) { sets = append(sets, column+" = ?"); args = append(args, value) }
	if patch.ReleaseIdentityJSON != nil {
		add("release_identity_json", strings.TrimSpace(*patch.ReleaseIdentityJSON))
	}
	if patch.ReleaseIdentitySHA256 != nil {
		add("release_identity_sha256", strings.TrimSpace(*patch.ReleaseIdentitySHA256))
	}
	if patch.RuntimeBindingJSON != nil {
		add("runtime_binding_json", strings.TrimSpace(*patch.RuntimeBindingJSON))
	}
	if patch.RuntimeBindingSHA256 != nil {
		add("runtime_binding_sha256", strings.TrimSpace(*patch.RuntimeBindingSHA256))
	}
	if patch.WorkspaceOwnership != nil {
		add("workspace_ownership", strings.TrimSpace(*patch.WorkspaceOwnership))
	}
	if patch.DesiredState != nil {
		add("desired_state", strings.TrimSpace(*patch.DesiredState))
	}
	if patch.ObservedState != nil {
		add("observed_state", strings.TrimSpace(*patch.ObservedState))
	}
	if patch.RuntimeIdentity != nil {
		add("runtime_identity", strings.TrimSpace(*patch.RuntimeIdentity))
	}
	if patch.RuntimeSpecSHA256 != nil {
		add("runtime_spec_sha256", strings.TrimSpace(*patch.RuntimeSpecSHA256))
	}
	if patch.RuntimeManifestJSON != nil {
		add("runtime_manifest_json", strings.TrimSpace(*patch.RuntimeManifestJSON))
	}
	if patch.LastErrorCode != nil {
		add("last_error_code", strings.TrimSpace(*patch.LastErrorCode))
	}
	if patch.LastErrorMessage != nil {
		add("last_error_message", strings.TrimSpace(*patch.LastErrorMessage))
	}
	if len(sets) > 0 {
		add("updated_at_unix_ms", op.UpdatedAtUnixMs)
		args = append(args, strings.TrimSpace(op.ServiceID))
		result, err = tx.Exec(`UPDATE managed_web_services SET `+strings.Join(sets, ", ")+` WHERE service_id = ?`, args...)
		if err != nil {
			return err
		}
		if count, err := result.RowsAffected(); err != nil || count != 1 {
			if err != nil {
				return err
			}
			return ErrManagedServiceNotFound
		}
	}
	if err := recordTemplateAdoption(tx, op); err != nil {
		return err
	}
	return tx.Commit()
}

func (r *Registry) MarkManagedOperationsInterrupted(ctx context.Context) error {
	if r == nil || r.db == nil {
		return errors.New("registry not initialized")
	}
	now := time.Now().UnixMilli()
	tx, err := r.db.BeginTx(nonNilContext(ctx), nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	rows, err := tx.Query(`SELECT operation_id, service_id, progress_detail_json FROM managed_web_service_operations WHERE state IN ('pending','running','cancelling') ORDER BY operation_id`)
	if err != nil {
		return err
	}
	type interruptedDetail struct{ operationID, serviceID, raw string }
	var details []interruptedDetail
	for rows.Next() {
		var operationID, serviceID, raw string
		if err := rows.Scan(&operationID, &serviceID, &raw); err != nil {
			_ = rows.Close()
			return err
		}
		detail, _, detailErr := decodeManagedOperationProgressDetail(raw)
		if detailErr != nil {
			_ = rows.Close()
			return fmt.Errorf("managed Web Service operation %s progress detail: %w", operationID, detailErr)
		}
		detail.StageStartedAtUnixMs, detail.UpdatedAtUnixMs = now, now
		_, canonical, err := canonicalManagedOperationProgressDetail(detail)
		if err != nil {
			_ = rows.Close()
			return err
		}
		details = append(details, interruptedDetail{operationID: operationID, serviceID: serviceID, raw: canonical})
	}
	if err := rows.Close(); err != nil {
		return err
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for _, detail := range details {
		if _, err := tx.Exec(`UPDATE managed_web_service_operations SET state='interrupted',stage='interrupted',error_code='OPERATION_INTERRUPTED',error_message='The runtime stopped before this operation completed.',updated_at_unix_ms=?,finished_at_unix_ms=?,progress_detail_json=? WHERE operation_id=?`, now, now, detail.raw, detail.operationID); err != nil {
			return err
		}
		result, err := tx.Exec(`UPDATE managed_web_services SET last_error_code='OPERATION_INTERRUPTED',last_error_message='The runtime stopped before this operation completed.',updated_at_unix_ms=? WHERE service_id=?`, now, detail.serviceID)
		if err != nil {
			return err
		}
		if count, err := result.RowsAffected(); err != nil || count != 1 {
			if err != nil {
				return err
			}
			return fmt.Errorf("managed Web Service %s for interrupted operation %s was not found", detail.serviceID, detail.operationID)
		}
	}
	return tx.Commit()
}

func nonNilContext(ctx context.Context) context.Context {
	if ctx == nil {
		return context.Background()
	}
	return ctx
}

// ManagedWorkspaceLocations is a bounded read of canonical service bindings.
func (r *Registry) ManagedWorkspaceLocations(ctx context.Context, after string, limit int) ([]ManagedService, error) {
	if limit < 1 || limit > 51 {
		return nil, errors.New("invalid location page size")
	}
	rows, err := r.db.QueryContext(ctx, `SELECT service_id,workspace_path FROM managed_web_services WHERE service_id>? ORDER BY service_id LIMIT ?`, after, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ManagedService{}
	for rows.Next() {
		var item ManagedService
		if err := rows.Scan(&item.ServiceID, &item.WorkspacePath); err != nil {
			return nil, err
		}
		out = append(out, item)
	}
	return out, rows.Err()
}
