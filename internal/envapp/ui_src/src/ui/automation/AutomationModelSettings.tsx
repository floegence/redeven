import { createMemo } from 'solid-js';
import { Cpu, BrainCircuit } from 'lucide-solid';
import { useI18n } from '../i18n';
import type { FlowerReasoningCapability, FlowerReasoningLevel } from '../../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { flowerReasoningCapabilityLevels } from '../../../../../flower_ui/src/reasoning';
import { AutomationChoice } from './AutomationChoice';
import { canvasCopy, modelIssueCopy } from './automationCanvasMessages';
import type { Definition, FlowNode } from './api';

export type AutomationModel = { id: string; label?: string; reasoning_capability?: FlowerReasoningCapability };

export function AutomationModelSettings(props: { models: AutomationModel[]; definition: Definition; node?: FlowNode; disabled: boolean; label: string; onChange: (patch: Pick<FlowNode, 'model'|'reasoning_level'>) => void }) {
  const i18n = useI18n(), inherit = () => canvasCopy[i18n.locale()].inherit;
  const levelLabel = (id: string) => i18n.t(`flowerSurface.reasoningControl.${(id || 'default') as FlowerReasoningLevel}`);
  const model = () => props.node?.model || props.definition.model;
  const name = (id: string) => props.models.find(m => m.id === id)?.label || id;
  const levels = (id: string) => flowerReasoningCapabilityLevels(props.models.find(m => m.id === id)?.reasoning_capability ?? {});
  const reasoning = () => (props.node ?? props.definition).reasoning_level ?? '';
  const selectedModel = createMemo(() => props.node ? props.node.model ?? '' : model());
  const selectedLevel = createMemo(() => reasoning() || (props.node ? '' : 'default'));
  const modelItems = createMemo(() => {
    const items = props.models.map(m => ({id:m.id, label:name(m.id)}));
    if (model() && !items.some(m => m.id === model())) items.unshift({id:model(), label:name(model())});
    if (props.node) items.unshift({id:'', label:`${inherit()} · ${name(props.definition.model) || modelIssueCopy[i18n.locale()].select}`});
    return items;
  });
  const levelItems = createMemo(() => {
    const items: {id:string; label:string}[] = levels(model()).map(level => ({id:level, label:levelLabel(level)}));
    if (props.node) items.unshift({id:'', label:`${inherit()} · ${levelLabel(props.definition.reasoning_level || 'default')}`});
    return items;
  });
  return <div class="automation-model-settings">
    <div class="automation-settings-property"><span class="automation-settings-property-label"><Cpu size={15}/>{props.label}</span><AutomationChoice label={props.label} placeholder={modelIssueCopy[i18n.locale()].select} items={modelItems()} value={selectedModel()} disabled={props.disabled || !props.models.length} onChange={id => {
      const next = id || props.definition.model, level = reasoning() || (props.node ? props.definition.reasoning_level : '') || 'default';
      props.onChange({model:id || undefined, ...(!levels(next).some(l => l === level) ? {reasoning_level:props.node ? 'default' : undefined} : {})});
    }}/></div>
    <div class="automation-settings-property"><span class="automation-settings-property-label"><BrainCircuit size={15}/>{i18n.t('flowerSurface.reasoningControl.label')}</span><AutomationChoice label={i18n.t('flowerSurface.reasoningControl.label')} items={levelItems()} value={selectedLevel()} disabled={props.disabled || (levelItems().length < 2 && levelItems().some(item => item.id === selectedLevel()))} onChange={id => props.onChange({reasoning_level:id || undefined})}/></div>
  </div>;
}
