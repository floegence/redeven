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
      <div class="automation-revision-meta">
        <span>{props.t('savedVersion')} <b>r{props.savedRevision}</b></span>
        <span>{props.t('yourDraft')} <b>r{props.draftRevision}</b></span>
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
