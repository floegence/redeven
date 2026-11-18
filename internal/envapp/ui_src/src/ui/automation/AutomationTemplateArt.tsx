import { Archive, ChartNoAxesCombined, Clock, FileText, Folder, Headset, ListChecks, Megaphone, Newspaper, NotebookPen, ReceiptText, Repeat2, Scale } from 'lucide-solid';
import type { TemplateID } from './automationCreationMessages';

const subjects = { research: Newspaper, meeting: NotebookPen, invoices: ReceiptText, quotes: Scale, release: Megaphone, pricing: ChartNoAxesCombined, support: Headset, project: ListChecks };
export const parameterIcons = { schedule: Clock, directory: Folder, source: Folder, file: FileText, output: Archive, execution: Repeat2 };
export function AutomationTemplateArt(props: { id: TemplateID }) {
  const Icon = subjects[props.id];
  return <span class="automation-recipe-print" aria-hidden="true"><Icon size={21} stroke-width={1.6}/></span>;
}
