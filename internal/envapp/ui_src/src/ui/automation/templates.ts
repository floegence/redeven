import type { Definition } from './api';

export type Starter = 'blank' | 'template' | 'guided';

/** Creation methods share an empty draft; Flower owns generated steps. */
export function starterDefinition(
  t: (key: string) => string,
  model: string,
  directory: string,
): Definition {
  return {
    format: 2, title: t('workflow'), goal: t('goal'), model,
    working_directory: directory, max_concurrent: 3, timeout_seconds: 1800,
    allow_partial: false, nodes: [],
  };
}
