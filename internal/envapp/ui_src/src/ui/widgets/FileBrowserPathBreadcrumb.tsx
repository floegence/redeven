import { cn } from '@floegence/floe-webapp-core'
import { ChevronRight } from '@floegence/floe-webapp-core/icons'
import { Dropdown, type DropdownItem } from '@floegence/floe-webapp-core/ui'
import { For, Show, createMemo, createSignal, onCleanup } from 'solid-js'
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
  const i18n = useI18n()
  const browser = useFileBrowser()
  let containerRef: HTMLElement | undefined
  let separatorMeasureRef: HTMLSpanElement | undefined
  let ellipsisMeasureRef: HTMLButtonElement | undefined
  const segmentMeasureRefs = new Map<FileBrowserPathSegment, HTMLElement>()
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

  const segments = createMemo(() => buildFileBrowserPathSegments(browser.currentPath(), browser.homeLabel()))

  const widthOf = (element?: Element) => element ? widths.get(element) ?? 0 : 0
  const layout = createMemo(() => {
    revision()
    return resolveFileBrowserPathLayout({
      containerWidth: widthOf(containerRef),
      segments: segments(),
      segmentWidths: segments().map(segment => widthOf(segmentMeasureRefs.get(segment))),
      separatorWidth: widthOf(separatorMeasureRef) || 16,
      ellipsisWidth: widthOf(ellipsisMeasureRef) || 28,
    })
  })

  const handleSegmentSelect = (segment: FileBrowserPathSegment) => {
    browser.setCurrentPath(segment.path)
  }

  return (
    <nav
      ref={element => { containerRef = measure(element) }}
      class={cn(PATH_BREADCRUMB_CONTAINER_CLASS, props.class)}
      aria-label={i18n.t('files.breadcrumbLabel')}
    >
      <For each={layout().visible}>
        {(segment, index) => (
          <>
            <Show when={index() > 0}>
              <ChevronRight class="h-3 w-3 shrink-0 text-muted-foreground/50" />
            </Show>
            <Show when={layout().shouldCollapse && index() === 1}>
              <CollapsedSegments
                segments={layout().collapsed}
                onSelect={handleSegmentSelect}
                showHiddenPathSegmentsLabel={i18n.t('files.showHiddenPathSegments')}
              />
              <ChevronRight class="h-3 w-3 shrink-0 text-muted-foreground/50" />
            </Show>
            <PathBreadcrumbItem
              actionSurfaceProps={REDEVEN_WORKBENCH_ACTION_SURFACE_PROPS}
              segment={segment}
              isLast={index() === layout().visible.length - 1}
              onClick={() => handleSegmentSelect(segment)}
              onActivate={props.onCurrentPathActivate}
              goToPathLabel={i18n.t('files.goToPath')}
            />
          </>
        )}
      </For>

      <div class="pointer-events-none absolute left-0 top-0 h-0 overflow-hidden whitespace-nowrap opacity-0" aria-hidden="true">
        <For each={segments()}>
          {(segment) => (
            <button
              ref={(el) => {
                segmentMeasureRefs.set(segment, measure(el))
                onCleanup(() => {
                  observer?.unobserve(el)
                  segmentMeasureRefs.delete(segment)
                })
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
    </nav>
  )
}

interface CollapsedSegmentsProps {
  segments: FileBrowserPathSegment[]
  onSelect: (segment: FileBrowserPathSegment) => void
  showHiddenPathSegmentsLabel: string
}

function CollapsedSegments(props: CollapsedSegmentsProps) {
  const items = createMemo<DropdownItem[]>(() => props.segments.map((segment) => ({
    id: segment.path,
    label: segment.name,
  })))

  const handleSelect = (path: string) => {
    const segment = props.segments.find((item) => item.path === path)
    if (segment) {
      props.onSelect(segment)
    }
  }

  return (
    <Dropdown
      trigger={(
        <button
          type="button"
          {...REDEVEN_WORKBENCH_ACTION_SURFACE_PROPS}
          class={cn(PATH_BREADCRUMB_ITEM_BASE_CLASS, PATH_BREADCRUMB_ANCESTOR_CLASS)}
          title={props.showHiddenPathSegmentsLabel}
        >
          …
        </button>
      )}
      items={items()}
      onSelect={handleSelect}
      align="start"
    />
  )
}

interface PathBreadcrumbItemProps {
  actionSurfaceProps: typeof REDEVEN_WORKBENCH_ACTION_SURFACE_PROPS
  segment: FileBrowserPathSegment
  isLast: boolean
  onClick: () => void
  onActivate?: () => void
  goToPathLabel: string
}

function PathBreadcrumbItem(props: PathBreadcrumbItemProps) {
  const clickableCurrentPath = () => props.isLast && typeof props.onActivate === 'function'

  return (
    <button
      type="button"
      {...props.actionSurfaceProps}
      onClick={() => {
        if (clickableCurrentPath()) {
          props.onActivate?.()
          return
        }
        props.onClick()
      }}
      disabled={props.isLast && !clickableCurrentPath()}
      title={clickableCurrentPath() ? props.goToPathLabel : undefined}
      class={cn(
        PATH_BREADCRUMB_ITEM_BASE_CLASS,
        props.isLast
          ? clickableCurrentPath()
            ? cn(PATH_BREADCRUMB_CURRENT_CLASS, 'cursor-pointer hover:bg-muted/50')
            : PATH_BREADCRUMB_CURRENT_CLASS
          : PATH_BREADCRUMB_ANCESTOR_CLASS,
      )}
    >
      <span class={props.isLast ? PATH_BREADCRUMB_CURRENT_TEXT_CLASS : PATH_BREADCRUMB_ANCESTOR_TEXT_CLASS}>
        {props.segment.name}
      </span>
    </button>
  )
}
