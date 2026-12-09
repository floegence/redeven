import { createSignal, Show, type Accessor, type Component } from 'solid-js';
import { SvgBlock, type MarkdownMediaLabels } from '@floegence/floe-webapp-core/chat';
import { Code, Eye } from '@floegence/floe-webapp-core/icons';

export interface FlowerSVGCodePreviewProps {
  source: string;
  labels: Accessor<Pick<MarkdownMediaLabels, 'showSource' | 'showPreview'>>;
}

export const FlowerSVGCodePreview: Component<FlowerSVGCodePreviewProps> = (props) => {
  const [sourceVisible, setSourceVisible] = createSignal(false);
  const showSourceLabel = () => (props.labels().showSource ?? 'Show SVG source').replace(/\bHTML\b/giu, 'SVG');
  const showPreviewLabel = () => props.labels().showPreview ?? 'Show preview';
  const toggleLabel = () => sourceVisible() ? showPreviewLabel() : showSourceLabel();

  return (
    <div class="flower-chat-svg-preview" data-flower-svg-preview data-view={sourceVisible() ? 'source' : 'preview'}>
      <div class="flower-chat-svg-toolbar">
        <span class="flower-chat-svg-kind">SVG</span>
        <button type="button" class="flower-chat-svg-toggle" aria-pressed={sourceVisible()}
          aria-label={toggleLabel()} title={toggleLabel()}
          onClick={() => setSourceVisible(value => !value)}>
          <Show when={sourceVisible()} fallback={<Code aria-hidden="true" />}><Eye aria-hidden="true" /></Show>
          <span>{toggleLabel()}</span>
        </button>
      </div>
      <div class="flower-chat-svg-canvas" hidden={sourceVisible()}>
        <SvgBlock content={props.source} class="flower-chat-svg-content" />
      </div>
      <div class="flower-chat-svg-source" hidden={!sourceVisible()}>
        <pre class="flower-chat-md-code-block"><code class="language-svg" data-flower-code-language="svg">{props.source}</code></pre>
      </div>
    </div>
  );
};
