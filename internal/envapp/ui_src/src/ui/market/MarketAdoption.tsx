import { createEffect, createSignal } from 'solid-js';
import { Dropdown } from '@floegence/floe-webapp-core/ui';
import { Check, ChevronDown, ChevronsUpDown, Download } from '@floegence/floe-webapp-core/icons';
import { useI18n } from '../i18n';
import type { AdoptionCount, MarketSort } from './adoption';

export function MarketSortControl(props: { value: MarketSort; onChange: (value: MarketSort) => void; active?: boolean }) {
  const i18n = useI18n();
  const [open, setOpen] = createSignal(false);
  createEffect(() => { if (props.active === false) setOpen(false); });
  return <Dropdown
    open={open() && props.active !== false}
    onOpenChange={setOpen}
    disabled={props.active === false}
    align="end"
    items={(['popular', 'total', 'updated', 'name'] as const).map(id => ({ id, label: i18n.t(`marketStatistics.${id}`),
      icon: () => id === props.value ? <Check class="size-4" /> : <span class="size-4" />,
    }))}
    onSelect={id => props.onChange(id as MarketSort)}
    triggerAriaLabel={i18n.t('marketStatistics.sort')}
    triggerClass="shrink-0 rounded-md"
    trigger={<span data-market-sort title={i18n.t(`marketStatistics.${props.value}`)} class="inline-flex min-h-9 items-center gap-2 rounded-md border px-3 text-xs font-medium">
      <ChevronsUpDown class="market-sort-icon hidden size-4" />
      <span data-market-sort-label>{i18n.t(`marketStatistics.${props.value}`)}</span><ChevronDown class="market-sort-chevron size-3.5" />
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
