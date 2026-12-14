import { distribution } from './flower_long_thread_contract.mjs';
export const switchBudget = Object.freeze({ minimumItems: 109600, warmSamples: 20, coldMs: 500, warmMaxMs: 50, editP95Ms: 500 });
const valid = value => Number.isFinite(value) && value >= 0;
export function validSelectionTiming(sample) {
  return sample?.trusted === true && sample.correct === true && valid(sample.ms) && valid(sample.firstInteractiveMs)
    && valid(sample.firstJointReadyMs) && sample.firstInteractiveMs <= sample.firstJointReadyMs && sample.firstJointReadyMs <= sample.ms;
}
export function validHistoryTiming(sample) {
  const outline = ['closed-process', 'open-process', 'user'].includes(sample.presentation);
  return valid(sample.firstReadableMs) && sample.firstReadableMs <= sample.firstJointReadyMs && sample.firstContentMs === sample.firstReadableMs
    && (outline ? sample.firstReplyMs === undefined : sample.presentation === 'assistant' && sample.firstReplyMs === sample.firstReadableMs);
}
export function evaluateSwitchTimings({ samples: input, emptyControlID }) {
  const failures = [];
  const samples = Array.isArray(input) && input.every(sample => sample && typeof sample === 'object') ? input : [];
  const summarize = (rows, key) => distribution(rows.map(sample => sample[key]).filter(valid));
  if (samples.length < switchBudget.warmSamples + 1) failures.push('complete opening and switching samples');
  if (!samples.every(sample => sample.id && typeof sample.cold === 'boolean' && validSelectionTiming(sample))) failures.push('trusted click to correct visible interactive destination');
  const history = samples.filter(sample => !emptyControlID || sample.id !== emptyControlID);
  if (!history.every(validHistoryTiming)) failures.push('visible canonical content in the selected history');
  if (samples.some(sample => sample.id === emptyControlID && [sample.firstReadableMs, sample.firstContentMs, sample.firstReplyMs].some(value => value !== undefined))) failures.push('unexpected empty control content');
  const cold = history.filter(sample => sample.cold);
  const warm = history.filter(sample => !sample.cold);
  const hits = samples.filter(sample => !sample.cold);
  if (!cold.length || cold.some(sample => !valid(sample.ms) || sample.ms > switchBudget.coldMs)) failures.push('cold opening budget');
  if (warm.length < switchBudget.warmSamples || hits.some(sample => !valid(sample.firstJointReadyMs) || sample.firstJointReadyMs > switchBudget.warmMaxMs)) failures.push('warm switching maximum budget');
  const timings = rows => ({ firstInteractiveMs: summarize(rows, 'firstInteractiveMs'), firstReadableMs: summarize(rows, 'firstReadableMs'),
    firstJointReadyMs: summarize(rows, 'firstJointReadyMs'), stableThreeFramesMs: summarize(rows, 'ms') });
  return { failures, cold: summarize(cold, 'ms'), warm: summarize(hits, 'firstJointReadyMs'), history: { cold: timings(cold), warm: timings(warm) } };
}

export function evaluateThreadSwitch(report) {
  const timings = evaluateSwitchTimings(report);
  const { failures } = timings;
  if (report.errors?.length !== 0) failures.push('renderer or transport errors');
  if (!report.editReads?.length || report.editReads.some(read => !read.exact || !Number.isFinite(read.ms) || read.ms < 0) || distribution(report.editReads.map(read => read.ms)).p95 > switchBudget.editP95Ms) failures.push('complete canonical edit read budget');
  if (report.editRequests !== report.editReads?.length) failures.push('unsolicited editing draft read');
  if (report.rapidSwitch?.correct !== true || report.rapidSwitch?.draftPreserved !== true) failures.push('rapid navigation and draft ownership');
  return { passed: failures.length === 0, ...timings, edit: distribution(report.editReads?.map(read => read.ms) ?? []) };
}
