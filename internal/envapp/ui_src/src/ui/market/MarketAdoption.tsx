import { Dropdown } from '@floegence/floe-webapp-core/ui';
import { ChevronDown, Download } from '@floegence/floe-webapp-core/icons';
import { useI18n } from '../i18n';
import type { AdoptionCount, MarketSort } from './adoption';

export function MarketSortControl(props: { value: MarketSort; onChange: (value: MarketSort) => void }) {
  const i18n = useI18n();
  return <Dropdown
    align="end"
    items={(['popular', 'total', 'updated', 'name'] as const).map(id => ({ id, label: i18n.t(`marketStatistics.${id}`) }))}
    onSelect={id => props.onChange(id as MarketSort)}
    triggerAriaLabel={i18n.t('marketStatistics.sort')}
    triggerClass="shrink-0 rounded-md"
    trigger={<span data-market-sort class="inline-flex min-h-9 items-center gap-2 rounded-md border px-3 text-xs font-medium">
      {i18n.t(`marketStatistics.${props.value}`)}<ChevronDown class="size-3.5" />
    </span>}
  />;
}

export function MarketAdoption(props: { value?: AdoptionCount; kind: 'plugin' | 'template' }) {
  const i18n = useI18n();
  const count = () => props.value
    ? new Intl.NumberFormat(i18n.locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(props.value.total)
    : undefined;
  const title = () => props.value ? i18n.t('marketStatistics.detail', {
    total: new Intl.NumberFormat(i18n.locale()).format(props.value.total),
    recent: new Intl.NumberFormat(i18n.locale()).format(props.value.recent),
    since: new Date(props.value.started_at).toLocaleDateString(i18n.locale()),
    sampled: new Date(props.value.sampled_at).toLocaleString(i18n.locale()),
  }) : i18n.t('marketStatistics.unknownDetail');
  return <span data-market-adoption class="inline-flex h-5 max-w-full items-center gap-1 overflow-hidden text-ellipsis whitespace-nowrap text-[11px] tabular-nums text-muted-foreground" title={title()} aria-label={title()}>
    <Download class="size-3 shrink-0" aria-hidden="true" />
    <span class="truncate">{count()
      ? i18n.t(props.kind === 'plugin' ? 'marketStatistics.installs' : 'marketStatistics.deployments', { count: count()! })
      : i18n.t('marketStatistics.unknown')}</span>
  </span>;
}
