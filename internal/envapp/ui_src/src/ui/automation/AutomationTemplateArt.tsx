import { For } from 'solid-js';
import { Archive, BookOpen, Check, Clock, FileCheck, FileText, Flag, Folder, GitMerge, ListChecks, ListFilter, Repeat2, Scale, Search, Send, ShieldCheck, Split, Workflow } from 'lucide-solid';
import type { TemplateID } from './automationCreationMessages';

type Node = [number, number, typeof Folder];
type Pattern = { nodes: Node[]; paths: string[] };
const patterns: Record<TemplateID, Pattern> = {
  single: { nodes: [[36,42,Folder],[90,42,ShieldCheck],[144,42,Send]], paths: ['M36 42H144'] },
  batch: { nodes: [[35,42,Folder],[89,20,FileText],[89,64,FileText],[145,42,Archive]], paths: ['M35 42C63 42 61 20 89 20S117 42 145 42','M35 42C63 42 61 64 89 64S117 42 145 42'] },
  refine: { nodes: [[55,42,FileText],[125,42,FileCheck]], paths: ['M55 42V32Q55 19 68 19H112Q125 19 125 32V42','M125 42V52Q125 65 112 65H68Q55 65 55 52V42'] },
  compare: { nodes: [[44,21,FileText],[44,63,BookOpen],[98,42,Scale],[149,42,Flag]], paths: ['M44 21C79 21 70 42 98 42H149','M44 63C79 63 70 42 98 42'] },
  track: { nodes: [[34,53,Clock],[90,53,Search],[146,27,Archive]], paths: ['M34 53H103Q115 53 120 40T146 27','M42 40V27H96'] },
  reconcile: { nodes: [[36,22,BookOpen],[36,62,Folder],[94,42,GitMerge],[147,42,Check]], paths: ['M36 22H54C74 22 72 42 94 42H147','M36 62H54C74 62 72 42 94 42'] },
  triage: { nodes: [[30,42,ListFilter],[86,42,Split],[143,21,Flag],[143,63,ListChecks]], paths: ['M30 42H86C112 42 111 21 143 21','M86 42C112 42 111 63 143 63'] },
  handoff: { nodes: [[37,53,Folder],[91,34,Workflow],[146,34,Send]], paths: ['M37 53H52C69 53 69 34 91 34H146'] },
};
export const parameterIcons = { schedule: Clock, directory: Folder, source: Folder, file: FileText, output: Archive, execution: Repeat2 };
export function AutomationTemplateArt(props: { id: TemplateID }) {
  const graph = patterns[props.id];
  return <span class="automation-recipe-print" aria-hidden="true"><svg viewBox="0 0 180 84" fill="none">
    <For each={graph.paths}>{d => <path d={d} stroke="currentColor" stroke-width="1.5" opacity=".56"/>}</For>
    <For each={graph.nodes}>{([x,y,Icon], i) => <g transform={`translate(${x} ${y})`}>
      <rect x="-13" y="-13" width="26" height="26" rx="6" class="automation-print-node" data-key={i() === graph.nodes.length - 1}/>
      <Icon x={-7} y={-7} size={14} stroke-width={1.7}/>
    </g>}</For>
  </svg></span>;
}
