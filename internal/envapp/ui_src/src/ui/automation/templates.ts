import type { Definition, FlowNode } from './api';
export type Starter = 'blank' | 'news' | 'inspection';
export function starterDefinition(
  kind: Starter,
  translateAutomation: (key: string) => string,
  model: string,
  directory: string,
): Definition {
  const base: Definition = {
    format: 2,
    output_directory: directory ? `${directory}/.redeven-runs` : "",
    title: translateAutomation(kind === 'blank' ? 'workflow' : kind),
    goal: translateAutomation(kind === 'blank' ? 'goal' : `${kind}Goal`),
    model,
    working_directory: directory,
    max_concurrent: 3,
    timeout_seconds: 1800,
    allow_partial: false,
    nodes: [],
  };
  const resultSchema = { type: 'object', required: ['summary', 'files', 'gaps'], properties: { summary: { type: 'string' }, files: { type: 'array', items: { type: 'string' } }, gaps: { type: 'array', items: { type: 'string' } } } };
  if (kind === 'blank') {
    return base;
  }
  const trigger: FlowNode = { id: 'start', title: translateAutomation('flow.schedule'), kind: 'trigger', depends_on: [], trigger: { mode: 'schedule', cadence: kind === 'news' ? { kind: 'daily', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, hour: 8, minute: 0 } : { kind: 'interval', interval_ms: 3600000 }, overlap: 'queue', capacity: 1, queue_limit: 10 } };
  const discover: FlowNode = { id: 'discover', title: translateAutomation(kind === 'news' ? 'newsSources' : 'flow.discoverTargets'), kind: 'task', depends_on: ['start'], instruction: translateAutomation(kind === 'news' ? 'newsSourcesInstruction' : 'flow.discoverTargetsInstruction'), output_schema: { type: 'array', items: { type: 'object', required: ['id', 'label', 'data'], properties: { id: { type: 'string' }, label: { type: 'string' }, data: {} } } } };
  const work: FlowNode = { id: 'work', title: translateAutomation(kind === 'news' ? 'newsResearch' : 'inspectionTargets'), kind: 'parallel', depends_on: ['discover'], items_from: 'discover', concurrency: 3, join_policy: kind === 'inspection' ? 'partial' : 'all', steps: [
    { id: 'read', title: translateAutomation('flow.readSource'), kind: 'task', depends_on: [], instruction: translateAutomation(kind === 'news' ? 'newsResearchInstruction' : 'inspectionTargetsInstruction') },
    { id: 'verify', title: translateAutomation('flow.verifyEvidence'), kind: 'task', depends_on: ['read'], instruction: translateAutomation(kind === 'news' ? 'newsResearchInstruction' : 'inspectionTargetsInstruction') },
  ] };
  const finish: FlowNode = { id: 'finish', title: translateAutomation(kind === 'news' ? 'newsSynthesis' : 'inspectionSynthesis'), kind: 'task', depends_on: ['work'], instruction: translateAutomation(kind === 'news' ? 'newsSynthesisInstruction' : 'inspectionSynthesisInstruction') + '\n\n' + translateAutomation('flow.fileReceiptInstruction'), output_schema: resultSchema };
  base.nodes = [trigger, discover, work, finish];
  base.allow_partial = kind === 'inspection';
  return base;
}
