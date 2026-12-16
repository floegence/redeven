import type { FlowerProviderModelNoteKey } from '../../../../../../flower_ui/src/settings/providerModelNotes';
import type {
  FlowerProviderModel,
  FlowerWebSearchAvailability,
  FlowerReasoningCapability,
  FlowerModelSelection,
  FlowerReasoningSelection,
} from '../../../../../../flower_ui/src/contracts/flowerSurfaceContracts';

export type PermissionSet = Readonly<{ read: boolean; write: boolean; execute: boolean }>;

export type PermissionPolicy = Readonly<{
  schema_version: number;
  local_max: PermissionSet;
  by_user?: Record<string, PermissionSet>;
  by_app?: Record<string, PermissionSet>;
}>;

export type AIProviderType = 'openai' | 'anthropic' | 'google' | 'moonshot' | 'kimi_code' | 'chatglm' | 'deepseek' | 'qwen' | 'openrouter' | 'xai' | 'groq' | 'ollama' | 'openai_compatible';

export type AIProviderModel = FlowerProviderModel;

export type AIInputModality = 'text' | 'image';

export type AIProviderWebSearch = import('../../../../../../flower_ui/src/contracts/flowerSurfaceContracts').FlowerProvider['web_search'];

export type AIProvider = Readonly<{
  enabled?: boolean;
  auth_method?: 'api_key' | 'chatgpt';
  account_id?: string;
  id: string;
  name?: string;
  type: AIProviderType;
  base_url?: string;
  responses_continuation?: boolean;
  require_api_key?: boolean;
  strict_tool_schema?: boolean;
  web_search?: AIProviderWebSearch;
  web_fetch?: import("../../../../../../flower_ui/src/contracts/flowerSurfaceContracts").FlowerProvider["web_fetch"];
  search_policy?: import('../../../../../../flower_ui/src/contracts/flowerSurfaceContracts').FlowerWebSearchPolicy;
  models?: AIProviderModel[];
  model_selection?: FlowerModelSelection;
}>;

export type AIPermissionType = 'readonly' | 'approval_required' | 'workspace' | 'auto_approval' | 'full_access';

export type AIConfig = Readonly<{
  current_model_id?: string;
  auto_update_model_catalog?: boolean;
  providers?: AIProvider[];
  permission_type?: AIPermissionType;
  computer_use_enabled?: boolean;
  tool_recovery_enabled?: boolean;
  tool_recovery_allow_path_rewrite?: boolean;
  tool_recovery_allow_probe_tools?: boolean;
  tool_recovery_fail_on_repeated_signature?: boolean;
}>;

export type AIModelProfile = Readonly<{
  current_model_id: string;
  providers: AIProvider[];
}>;

export type AISecretsView = Readonly<{
  provider_api_key_set: Record<string, boolean>;
  web_search_provider_api_key_set: Record<string, boolean>;
}>;

export type AIRuntimeStatus = Readonly<{
  platform_available?: boolean;
  remote_configured?: boolean;
  desktop_model_source?: Readonly<{
    binding_state?: string;
    connected?: boolean;
    configured?: boolean;
    available?: boolean;
    model_source?: string;
    session_id?: string;
    expires_at_unix_ms?: number;
    connected_at_unix_ms?: number;
    model_count?: number;
    missing_key_provider_ids?: string[];
    last_error?: string;
  }> | null;
}>;

export type AgentSettingsResponse = Readonly<{
  ai_models?: Readonly<{ current_model: string; directory: Omit<import('../../../../../../flower_ui/src/contracts/flowerSurfaceContracts').FlowerModelDirectory, 'current_model_id'> }>;
  auth_capabilities?: import('../../../../../../flower_ui/src/contracts/flowerSurfaceContracts').FlowerSettingsSnapshot['auth_capabilities'];
  chatgpt_accounts?: import('../../../../../../flower_ui/src/contracts/flowerSurfaceContracts').FlowerSettingsSnapshot['chatgpt_accounts'];
  config_path: string;
  connection: Readonly<{
    access_point_origin: string;
    environment_id: string;
    agent_instance_id: string;
    direct: Readonly<{
      artifact_provisioned: boolean;
      expires_at_unix_s: number;
    }>;
  }>;
  runtime: Readonly<{ agent_home_dir: string; shell: string; filesystem_scope?: FilesystemScope | null }>;
  logging: Readonly<{ log_format: string; log_level: string }>;
  codespaces: Readonly<{ code_server_port_min: number; code_server_port_max: number }>;
  permission_policy: PermissionPolicy | null;
  ai: AIConfig | null;
  ai_runtime?: AIRuntimeStatus | null;
  ai_secrets?: AISecretsView | null;
  ai_readiness?: unknown;
}>;

export type FilesystemScope = Readonly<{
  schema_version: number;
  default_root_id?: string;
  roots: readonly FilesystemRootPolicy[];
}>;

export type FilesystemRootPolicy = Readonly<{
  id: string;
  label: string;
  path: string;
  kind: 'home' | 'computer' | 'custom';
  permissions: Readonly<{ read: boolean; write: boolean }>;
  hidden?: boolean;
  system?: boolean;
}>;

export type SettingsAIUpdateMeta = Readonly<{
  apply_scope?: string;
  active_run_count?: number;
}>;

export type SettingsUpdateResponse = Readonly<{
  settings: AgentSettingsResponse;
  ai_update?: SettingsAIUpdateMeta | null;
}>;

/** Flat request fields accepted by PUT /_redeven_proxy/api/settings. */
export type SettingsUpdateRequest = Readonly<{
  agent_home_dir?: string;
  shell?: string;
  filesystem_scope?: FilesystemScope;
  log_format?: string;
  log_level?: string;
  code_server_port_min?: number;
  code_server_port_max?: number;
  permission_policy?: PermissionPolicy | null;
}>;

export type PermissionRow = { key: string; read: boolean; write: boolean; execute: boolean };

export type AIProviderModelRow = {
  supports_tools?: boolean;
  model_digest?: string;
  quantization?: string;
  unavailable?: boolean;
  web_search?: FlowerWebSearchAvailability;
  web_search_enabled?: boolean;
  display_name?: string;
  status?: string;
  model_name: string;
  wire_model_name?: string;
  context_window?: number;
  max_output_tokens?: number;
  effective_context_window_percent?: number;
  input_modalities?: AIInputModality[];
  reasoning_capability?: FlowerReasoningCapability;
  default_reasoning_selection?: FlowerReasoningSelection;
};

export type AIProviderRow = {
  enabled?: boolean;
  auth_method?: 'api_key' | 'chatgpt';
  account_id?: string;
  chatgpt_account?: import('../../../../../../flower_ui/src/contracts/flowerSurfaceContracts').FlowerChatGPTAccount;
  id: string;
  name: string;
  type: AIProviderType;
  base_url: string;
  responses_continuation?: boolean;
  require_api_key?: boolean;
  strict_tool_schema?: boolean;
  web_search?: AIProviderWebSearch;
  web_fetch?: import("../../../../../../flower_ui/src/contracts/flowerSurfaceContracts").FlowerProvider["web_fetch"];
  search_policy?: import('../../../../../../flower_ui/src/contracts/flowerSurfaceContracts').FlowerWebSearchPolicy;
  models: AIProviderModelRow[];
  model_selection?: FlowerModelSelection;
  model_defaults?: readonly import('../../../../../../flower_ui/src/contracts/flowerSurfaceContracts').FlowerProviderModel[];
  catalog_error?: string;
  catalog_models?: readonly import('../../../../../../flower_ui/src/contracts/flowerSurfaceContracts').FlowerProviderModel[];
};

export type AIProviderModelPreset = Readonly<{
  model_digest?: string;
  quantization?: string;
  unavailable?: boolean;
  web_search?: FlowerWebSearchAvailability;
  web_search_enabled?: boolean;
  display_name?: string;
  status?: string;
  model_name: string;
  wire_model_name?: string;
  context_window: number;
  max_output_tokens?: number;
  effective_context_window_percent?: number;
  input_modalities?: readonly AIInputModality[];
  reasoning_capability?: FlowerReasoningCapability;
  default_reasoning_selection?: FlowerReasoningSelection;
  note_key?: FlowerProviderModelNoteKey;
}>;

export type AIProviderPreset = Readonly<{
  type: AIProviderType;
  name: string;
  default_base_url: string;
  web_search?: AIProviderWebSearch;
  web_fetch?: import("../../../../../../flower_ui/src/contracts/flowerSurfaceContracts").FlowerProvider["web_fetch"];
  search_policy?: import('../../../../../../flower_ui/src/contracts/flowerSurfaceContracts').FlowerWebSearchPolicy;
  models: readonly AIProviderModelPreset[];
}>;


export type AIPreservedUIFields = {
  permission_type?: AIPermissionType;
  tool_recovery_enabled?: boolean;
  tool_recovery_allow_path_rewrite?: boolean;
  tool_recovery_allow_probe_tools?: boolean;
  tool_recovery_fail_on_repeated_signature?: boolean;
};
