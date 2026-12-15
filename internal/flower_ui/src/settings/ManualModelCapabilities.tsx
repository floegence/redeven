import { Select } from '@floegence/floe-webapp-core/ui';
import type { FlowerProviderModel, FlowerProviderType, FlowerReasoningCapability } from '../contracts/flowerSurfaceContracts';
import type { ModelCatalogCopy } from './modelCatalogCopy';

const reasoningShapes: Partial<Record<FlowerProviderType, string>> = {
  openai: 'openai_responses_reasoning_effort', openai_compatible: 'openai_chat_reasoning_effort',
  anthropic: 'anthropic_thinking_budget_tokens', google: 'google_interactions_thinking_level',
  moonshot: 'kimi_thinking_type', chatglm: 'glm_thinking_type', qwen: 'qwen_enable_thinking',
  deepseek: 'deepseek_responses_reasoning_effort', xai: 'openai_chat_reasoning_effort', groq: 'openai_chat_reasoning_effort',
  openrouter: 'openrouter_reasoning_metadata',
};

export function manualReasoningCapability(type: FlowerProviderType, baseURL: string, enabled: boolean): FlowerReasoningCapability {
  const shape = enabled ? reasoningShapes[type] : undefined;
  if (!shape) return {};
  const effort = shape.includes('effort') || shape === 'google_interactions_thinking_level' || shape === 'openrouter_reasoning_metadata';
  return {
    kind: effort ? 'effort' : 'toggle', wire_shape: shape,
    supported_levels: effort ? ['low', 'medium', 'high'] : ['on'],
    disable_supported: !effort,
    ...(shape === 'anthropic_thinking_budget_tokens' ? { kind: 'budget', budget_shape: shape, min_budget_tokens: 1024 } : {}),
    ...(shape === 'qwen_enable_thinking' ? { budget_shape: 'qwen_thinking_budget' } : {}),
    source_urls: [baseURL], source_checked_at: new Date().toISOString().slice(0, 10), fixture: 'manual_provider_capability',
  };
}

export function ManualModelCapabilities(props: Readonly<{
  model: FlowerProviderModel; type: FlowerProviderType; baseURL: string; copy: ModelCatalogCopy;
  disabled?: boolean; onChange: (patch: Partial<FlowerProviderModel>) => void;
}>) {
  const toolSupport = () => {
    const supported = props.model.supports_tools;
    if (supported === undefined) return '';
    return supported ? 'supported' : 'unsupported';
  };
  const reasoning = () => props.model.reasoning_capability?.wire_shape ? 'enabled' : 'disabled';
  return <div class="grid grid-cols-2 items-end gap-3">
    <label class="block space-y-1">
      <span class="text-xs font-medium">{props.copy.tools}</span>
      <Select class="h-8" ariaLabel={props.copy.tools}
        value={toolSupport()}
        required invalid={props.model.supports_tools === undefined} disabled={props.disabled}
        placeholder={props.copy.toolsUnknown}
        options={[{ value: 'supported', label: props.copy.reasoningEnabled }, { value: 'unsupported', label: props.copy.toolsUnsupported }]}
        onChange={value => props.onChange({ supports_tools: value === 'supported' })} />
    </label>
    <div class="space-y-1">
      <label class="text-xs font-medium">{props.copy.reasoning}</label>
      <Select value={reasoning()}
        ariaLabel={props.copy.reasoning} disabled={props.disabled || !reasoningShapes[props.type]}
        options={[{ value: 'disabled', label: props.copy.reasoningDisabled }, { value: 'enabled', label: props.copy.reasoningEnabled }]}
        onChange={value => props.onChange({ reasoning_capability: manualReasoningCapability(props.type, props.baseURL, value === 'enabled'),
          default_reasoning_selection: value === 'enabled' && props.type === 'anthropic' ? { level: 'on', budget_tokens: 1024 } : undefined })} />
    </div>
  </div>;
}
