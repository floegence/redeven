import { describe, expect, it } from 'vitest';
import {
  layoutNodes,
  descendants,
  reportDocument,
  type FlowNode,
  latestAttempts,
  type Run,
} from './api';
import { automationMessages, automationText } from './messages';
import { automationFlowerMessages } from './automationFlowerMessages';
import { automationAuthorizationMessages } from './automationAuthorizationMessages';
import { automationSurfaceMessages } from './automationSurfaceMessages';
import { automationArtifactMessages } from './automationArtifactMessages';
import { starterDefinition } from './testing/legacyStarterFixture';
import { SUPPORTED_LOCALES } from '../i18n/localeMeta';
const node = (id: string, depends_on: string[] = []): FlowNode => ({
  id,
  title: id,
  kind: 'agent',
  depends_on,
});
describe('workflow projection', () => {
  it('places dependencies before consumers irrespective of source ordering', () => {
    const values = layoutNodes([
      node('c', ['a', 'b']),
      node('b', ['a']),
      node('a'),
    ]);
    expect(values.find((n) => n.node.id === 'c')!.x).toBeGreaterThan(
      values.find((n) => n.node.id === 'b')!.x,
    );
    expect(
      descendants(
        values.map((n) => n.node),
        'b',
      ),
    ).toEqual(new Set(['b', 'c']));
  });
  it('retains stable item identities when attempts are retried', () => {
    const run = {
      attempts: [
        {
          id: 'old',
          node_id: 'n',
          item: { id: 'a' },
          number: 1,
          state: 'failed',
        },
        {
          id: 'b',
          node_id: 'n',
          item: { id: 'b' },
          number: 1,
          state: 'completed',
        },
        {
          id: 'retry',
          node_id: 'n',
          item: { id: 'a' },
          number: 2,
          state: 'completed',
        },
      ],
    } as Run;
    expect(latestAttempts(run, 'n').map((a) => a.id)).toEqual(['retry', 'b']);
  });
  it('sets a restrictive preview policy before untrusted HTML', () => {
    const doc = reportDocument('<script>parent.alert(1)</script>');
    expect(doc.indexOf('default-src')).toBeLessThan(doc.indexOf('<script>'));
    expect(doc).toContain("form-action 'none'");
  });
  it.each(SUPPORTED_LOCALES)(
    'has explicit complete automation messages in %s',
    (locale) => {
      const flatten = (value: object, prefix = ''): Record<string, string> =>
        Object.fromEntries(
          Object.entries(value).flatMap(([key, child]) => {
            const name = prefix ? `${prefix}.${key}` : key;
            return typeof child === 'string'
              ? [[name, child]]
              : Object.entries(flatten(child, name));
          }),
        );
      const base = flatten({ ...automationMessages['en-US'], flowerEntry: automationFlowerMessages['en-US'], delivery: automationArtifactMessages['en-US'], surfaces: automationSurfaceMessages['en-US'], authorization: automationAuthorizationMessages['en-US'] });
      const actual = flatten({ ...automationMessages[locale], flowerEntry: automationFlowerMessages[locale], delivery: automationArtifactMessages[locale], surfaces: automationSurfaceMessages[locale], authorization: automationAuthorizationMessages[locale] });
      expect(Object.keys(actual).sort()).toEqual(Object.keys(base).sort());
      for (const [key, text] of Object.entries(base)) {
        expect(actual[key].trim()).not.toBe('');
        expect(actual[key].match(/\{[A-Za-z0-9_]+\}/g) ?? []).toEqual(
          text.match(/\{[A-Za-z0-9_]+\}/g) ?? [],
        );
      }
    },
  );
});

it.each(SUPPORTED_LOCALES)('creates localized starter instructions with a stable source contract in %s', locale => {
  const t = (key: string) => automationText(locale, key);
  const news = starterDefinition('news', t, 'provider/model', '/work');
  expect(news.nodes[1].instruction).toBe(t('newsSourcesInstruction'));
  expect(news.nodes[2].steps?.[0].instruction).toBe(t('newsResearchInstruction'));
  expect(news.nodes[3].instruction).toBe(t('newsSynthesisInstruction') + '\n\n' + t('flow.fileReceiptInstruction'));
  expect(news.nodes[1].output_schema).toMatchObject({ type: 'array', items: { required: ['id', 'label', 'data'] } });
  expect(news.format).toBe(2);
  expect(news).not.toHaveProperty("output_directory");
  expect(news.working_directory).toBe("/work");
  expect(news.nodes.map(node => node.kind)).toEqual(['trigger', 'task', 'parallel', 'task']);
  expect(news.nodes[2].steps?.map(node => node.kind)).toEqual(['task', 'task']);
  const inspection = starterDefinition('inspection', t, 'provider/model', '/work');
  expect(inspection.nodes[2].steps?.[0].instruction).toBe(t('inspectionTargetsInstruction'));
  expect(inspection.nodes[3].instruction).toBe(t('inspectionSynthesisInstruction') + '\n\n' + t('flow.fileReceiptInstruction'));
});

it('handles omitted and null root dependencies without rewriting definitions', () => {
  const values: FlowNode[] = [{ id: 'a', title: 'Root', kind: 'task', depends_on: null }, { id: 'b', title: 'Block', kind: 'parallel', steps: [{ id: 'nested', title: 'Nested', kind: 'task' }] }, node('c', ['a'])];
  expect(layoutNodes(values).find(item => item.node.id === 'c')!.x).toBeGreaterThan(layoutNodes(values)[0].x);
  expect(descendants(values, 'a')).toEqual(new Set(['a', 'c']));
  expect(layoutNodes(values[1].steps!)).toHaveLength(1);
  expect(values[0].depends_on).toBeNull();
  expect(values[1].steps![0]).not.toHaveProperty('depends_on');
});
