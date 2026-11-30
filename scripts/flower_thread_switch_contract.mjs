import { distribution } from './flower_long_thread_contract.mjs';
export const switchBudget = Object.freeze({ minimumItems: 109600, warmSamples: 20, coldMs: 500, warmMaxMs: 50, editP95Ms: 500 });
export function evaluateThreadSwitch(report) {
  const failures = [];
  if (report.errors?.length !== 0) failures.push('renderer or transport errors');
  if (!Array.isArray(report.samples) || report.samples.length < switchBudget.warmSamples + 1) failures.push('complete opening and switching samples');
  if (!report.samples?.every(sample => sample.trusted && sample.correct && Number.isFinite(sample.ms) && sample.ms >= 0)) failures.push('trusted click to correct visible interactive destination');
  const history = (report.samples ?? []).filter(sample => !report.emptyControlID || sample.id !== report.emptyControlID);
  if (!history.every(sample => {
    const outline = ['closed-process', 'open-process', 'user'].includes(sample.presentation);
    const visible = outline ? sample.firstContentMs : sample.firstReplyMs;
    return sample.id && (!outline || sample.firstReplyMs === undefined) && Number.isFinite(visible) && visible >= 0 && visible <= sample.firstInteractiveMs && visible <= sample.ms;
  })) failures.push('visible canonical content in the selected history');
  const cold = history.filter(sample => sample.cold).map(sample => sample.ms);
  const hits = (report.samples ?? []).filter(sample => !sample.cold);
  const warm = hits.map(sample => sample.firstInteractiveMs).filter(value => Number.isFinite(value) && value >= 0);
  if (!cold.length || Math.max(...cold) > switchBudget.coldMs) failures.push('cold opening budget');
  if (history.filter(sample => !sample.cold).length < switchBudget.warmSamples || warm.length !== hits.length || hits.some(sample => sample.firstInteractiveMs > sample.ms || sample.firstReplyMs > sample.firstInteractiveMs) || Math.max(...warm) > switchBudget.warmMaxMs) failures.push('warm switching maximum budget');
  if (!report.editReads?.length || report.editReads.some(read => !read.exact || !Number.isFinite(read.ms) || read.ms < 0) || distribution(report.editReads.map(read => read.ms)).p95 > switchBudget.editP95Ms) failures.push('complete canonical edit read budget');
  if (report.editRequests !== report.editReads?.length) failures.push('unsolicited editing draft read');
  if (report.rapidSwitch?.correct !== true || report.rapidSwitch?.draftPreserved !== true) failures.push('rapid navigation and draft ownership');
  return { passed: failures.length === 0, failures, cold: distribution(cold), warm: distribution(warm), edit: distribution(report.editReads?.map(read => read.ms) ?? []) };
}
