import { AutomationChangeList } from './AutomationChangeList';
import type { Definition } from './api';
import type { DefinitionChange } from './definitionEdits';
import type { RedevenLocale } from '../i18n';
export function AutomationRevisionReview(props: {
  saved: Definition;
  draft: Definition;
  savedRevision: number;
  draftRevision: number;
  changes: DefinitionChange[];
  locale: RedevenLocale;
  t: (key: string) => string;
  onLocate?: (path: string[]) => void;
}) {
  return (
    <div class="automation-revision-review">
      <div class="automation-revision-grid">
        <section
          class="automation-revision"
          aria-label={props.t('savedVersion')}
        >
          <header>
            <h3>{props.t('savedVersion')}</h3>
            <span>r{props.savedRevision}</span>
          </header>
        </section>
        <section class="automation-revision" aria-label={props.t('yourDraft')}>
          <header>
            <h3>{props.t('yourDraft')}</h3>
            <span>r{props.draftRevision}</span>
          </header>
        </section>
      </div>
      <AutomationChangeList
        changes={props.changes}
        definition={props.draft}
        locale={props.locale}
        t={props.t}
        onLocate={props.onLocate}
      />
    </div>
  );
}
