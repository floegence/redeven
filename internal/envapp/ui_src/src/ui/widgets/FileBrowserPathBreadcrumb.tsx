import { cn } from '@floegence/floe-webapp-core'
import { ChevronRight, Folder } from '@floegence/floe-webapp-core/icons'
import { Dropdown } from '@floegence/floe-webapp-core/ui'
import { For, Show, createMemo, createSignal, onCleanup } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import { useFileBrowser } from '@floegence/floe-webapp-core/file-browser'

import {
  buildFileBrowserPathSegments,
  resolveFileBrowserPathLayout,
  type FileBrowserPathSegment,
} from './fileBrowserPathLayout'
import { REDEVEN_WORKBENCH_ACTION_SURFACE_PROPS } from '../workbench/surface/workbenchActionSurface'
import { useI18n } from '../i18n'

export interface FileBrowserPathBreadcrumbProps {
  class?: string
  onCurrentPathActivate?: () => void
}

const PATH_BREADCRUMB_ITEM_BASE_CLASS =
  'text-[length:var(--floe-type-control)] px-1.5 py-0.5 rounded transition-colors duration-120 focus:outline-none focus-visible:ring-1 focus-visible:ring-ring'
const PATH_BREADCRUMB_ANCESTOR_CLASS =
  'shrink-0 cursor-pointer text-muted-foreground hover:bg-muted/50 hover:text-foreground'
const PATH_BREADCRUMB_CURRENT_CLASS =
  'min-w-0 flex-1 cursor-default justify-start font-medium text-foreground'
const PATH_BREADCRUMB_ANCESTOR_TEXT_CLASS = 'block max-w-[8rem] truncate'
const PATH_BREADCRUMB_CURRENT_TEXT_CLASS = 'block min-w-0 truncate'

const PATH_BREADCRUMB_CONTAINER_CLASS = 'relative flex min-w-0 items-center gap-1 overflow-hidden'

export function FileBrowserPathBreadcrumb(props: FileBrowserPathBreadcrumbProps) {
  const browser = useFileBrowser()
  return <PathBreadcrumb {...props} path={browser.currentPath()} rootLabel={browser.homeLabel()} navigate={path => browser.setCurrentPath(path)} />
}

export function PathBreadcrumb(props: FileBrowserPathBreadcrumbProps & {
  path: string
  rootLabel: string
  navigate: (path: string) => void
  embedded?: boolean
}) {
  const i18n = useI18n()
  let containerRef: HTMLElement | undefined
  let separatorMeasureRef: HTMLSpanElement | undefined
  let ellipsisMeasureRef: HTMLButtonElement | undefined
  const segmentMeasureRefs = new WeakMap<FileBrowserPathSegment, HTMLElement>()
  const widths = new WeakMap<Element, number>()
  const [revision, setRevision] = createSignal(0)
  const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(entries => {
    let changed = false
    for (const entry of entries) {
      const width = Math.round(entry.borderBoxSize[0]?.inlineSize ?? 0)
      if (width && widths.get(entry.target) !== width) {
        widths.set(entry.target, width)
        changed = true
      }
    }
    if (changed) setRevision(value => value + 1)
  })
  const measure = <ElementType extends HTMLElement>(element: ElementType) => {
    observer?.observe(element, { box: 'border-box' })
    return element
  }
  onCleanup(() => observer?.disconnect())

  const segments = createMemo(() => buildFileBrowserPathSegments(props.path, props.rootLabel))

  const widthOf = (element?: Element) => element ? widths.get(element) ?? 0 : 0
  const layout = createMemo(() => {
    revision()
    return resolveFileBrowserPathLayout({
      containerWidth: widthOf(containerRef),
      segments: segments(),
      segmentWidths: segments().map(segment => widthOf(segmentMeasureRefs.get(segment))),
      separatorWidth: (widthOf(separatorMeasureRef) || 16) + (props.embedded ? 8 : 0),
      ellipsisWidth: widthOf(ellipsisMeasureRef) || 28,
    })
  })

  return (
    <Dynamic component={props.embedded ? 'div' : 'nav'}
      ref={(element: HTMLElement) => { containerRef = measure(element) }}
      class={cn(PATH_BREADCRUMB_CONTAINER_CLASS, props.class)}
      aria-label={props.embedded ? undefined : i18n.t('files.breadcrumbLabel')}
    >
      <For each={layout().visible}>
        {(segment, index) => {
          const current = segment === segments().at(-1)
          const activate = current && props.onCurrentPathActivate
          return <>
            <Show when={index() > 0}>
              <ChevronRight class="h-3 w-3 shrink-0 text-muted-foreground/50" />
            </Show>
            <Show when={layout().shouldCollapse && index() === 1}>
              <Dropdown
                triggerAriaLabel={i18n.t('files.showHiddenPathSegments')}
                trigger={<span {...REDEVEN_WORKBENCH_ACTION_SURFACE_PROPS} class={cn('block',PATH_BREADCRUMB_ITEM_BASE_CLASS, PATH_BREADCRUMB_ANCESTOR_CLASS)} title={i18n.t('files.showHiddenPathSegments')}>…</span>}
                items={() => layout().collapsed.map(segment => ({id:segment.path,label:segment.name,icon:() => <Folder class="path-menu-folder" size={14} />}))}
                onSelect={props.navigate}
                align="start"
              />
              <ChevronRight class="h-3 w-3 shrink-0 text-muted-foreground/50" />
            </Show>
            <button
              type="button"
              {...REDEVEN_WORKBENCH_ACTION_SURFACE_PROPS}
              onClick={() => activate ? activate() : props.navigate(segment.path)}
              disabled={current && !activate}
              title={activate ? i18n.t('files.goToPath') : segment.path}
              aria-current={current ? 'location' : undefined}
              class={cn(PATH_BREADCRUMB_ITEM_BASE_CLASS, current ? PATH_BREADCRUMB_CURRENT_CLASS : PATH_BREADCRUMB_ANCESTOR_CLASS, activate && 'cursor-pointer hover:bg-muted/50')}
            >
              <span class={current ? PATH_BREADCRUMB_CURRENT_TEXT_CLASS : PATH_BREADCRUMB_ANCESTOR_TEXT_CLASS}>{segment.name}</span>
            </button>
          </>
        }}
      </For>

      <div class="pointer-events-none absolute left-0 top-0 h-0 overflow-hidden whitespace-nowrap opacity-0" aria-hidden="true">
        <For each={segments()}>
          {(segment) => (
            <button
              ref={(el) => {
                segmentMeasureRefs.set(segment, measure(el))
                onCleanup(() => observer?.unobserve(el))
              }}
              type="button"
              tabindex={-1}
              class={cn(PATH_BREADCRUMB_ITEM_BASE_CLASS, PATH_BREADCRUMB_ANCESTOR_CLASS)}
            >
              <span class={PATH_BREADCRUMB_ANCESTOR_TEXT_CLASS}>{segment.name}</span>
            </button>
          )}
        </For>
        <span
          ref={element => { separatorMeasureRef = measure(element) }}
          class="inline-flex h-3 w-3 items-center justify-center"
        >
          <ChevronRight class="h-3 w-3" />
        </span>
        <button
          ref={element => { ellipsisMeasureRef = measure(element) }}
          type="button"
          {...REDEVEN_WORKBENCH_ACTION_SURFACE_PROPS}
          tabindex={-1}
          class={cn(PATH_BREADCRUMB_ITEM_BASE_CLASS, PATH_BREADCRUMB_ANCESTOR_CLASS)}
        >
          …
        </button>
      </div>
    </Dynamic>
  )
}
