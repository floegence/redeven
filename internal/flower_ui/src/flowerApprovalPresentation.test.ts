import { describe, expect, it } from 'vitest';
import type { FlowerApprovalAction } from './contracts/flowerSurfaceContracts';
import { presentFlowerApproval } from './flowerApprovalPresentation';
import { extensionI18n } from './extensions/context';
import { toolActivityEnUS } from './toolActivityCopy';

const copy = {
  toolActivity: toolActivityEnUS,
  extensions: extensionI18n(),
  title: 'Allow the following action?',
  editFile: 'Edit file',
  runCommand: 'Run command',
  accessNetwork: 'Access network resource',
  outsideWorkspaceRisk: 'Outside workspace',
  writesFilesRisk: 'Changes files',
  executeRequestedAction: 'Execute requested action',
  workingDirectory: (target: string) => `Working directory: ${target}`,
};

function action(input: Partial<FlowerApprovalAction> & Pick<FlowerApprovalAction, 'tool_name'>): FlowerApprovalAction {
  return {
    action_id: 'approval-a', origin: 'main_tool', run_id: 'run-a', tool_id: 'tool-a',
    state: 'requested', status: 'pending', requested_at_ms: 1, can_approve: true,
    summary: { label: 'Requested action' },
    ...input,
  };
}

describe('presentFlowerApproval', () => {
  it('names the requested skill even when only a legacy label is available', () => {
    const skill = (label: string) => presentFlowerApproval(action({ tool_name: 'skill_use', summary: { label } }), copy);
    expect(skill('redeven-automation-authoring').operationLabel).toBe('Load skill · Automation workflows');
    expect(skill('skill_use').operationLabel).toBe('Load skill');
    expect(presentFlowerApproval(action({ tool_name: 'skill_use', summary: {
      label: 'Other name', targets: [{ kind: 'skill', label: 'notes@abc/organize' }],
    } }), copy).operationLabel).toBe('Load skill · notes@abc/organize');
  });

  it('identifies the parent file and the creation of a separate copy', () => {
    const result = presentFlowerApproval(action({ tool_name: 'parent_file_copy', summary: {
      label: 'parent_file_copy', targets: [{ kind: 'file', label: 'report.csv' }], effects: ['write'],
    } }), copy);
    expect(result).toMatchObject({ operationKind: 'file', operationLabel: 'Copy from parent conversation', targets: ['report.csv'] });
  });

  it('identifies workflow edits that have no human label', () => {
    expect(presentFlowerApproval(action({ tool_name: 'automation_edit_definition', summary: { label: 'automation_edit_definition' } }), copy).operationLabel).toBe('Edit canvas');
  });

  it('shows the shared shell identity and exact input before approval', () => {
    const input = JSON.stringify({ text: 'printf "  "', submit: true });
    const result = presentFlowerApproval(action({ tool_name: 'shared_terminal_send_input', summary: {
      label: 'Send input', targets: [{kind: 'terminal_session', label: 'session-one'}, {kind: 'command', label: input}],
    } }), copy);
    expect(result).toMatchObject({operationKind: 'terminal', operationLabel: 'Send input to shared terminal', command: input, targets: ['session-one']});
  });

  it.each([['command_write_stdin', 'Send input to command'], ['command_terminate', 'Stop command'], ['shared_terminal_create', 'Create shared terminal']])('identifies %s independently of the model label', (tool_name, operationLabel) => {
    expect(presentFlowerApproval(action({ tool_name }), copy)).toMatchObject({ operationKind: 'terminal', operationLabel });
  });

  it('preserves command whitespace for exact inspection and copying', () => {
    const command = '  printf "first line"\n\nprintf "second line"\n';
    expect(presentFlowerApproval(action({ tool_name: 'command_run', summary: { label: command.trim(), command } }), copy)).toMatchObject({
      command, operationLabel: 'Run command',
    });
  });
  it.each(['file_write', 'file_apply_patch'])('presents %s as a file edit', (toolName) => {
    const presentation = presentFlowerApproval(action({
      tool_name: toolName,
      summary: { label: toolName, targets: [{ kind: 'file', label: '回声之王.md' }] },
    }), copy);

    expect(presentation).toMatchObject({
      title: 'Allow the following action?',
      operationLabel: 'Edit file',
      targets: ['回声之王.md'],
    });
    expect(JSON.stringify(presentation)).not.toContain(toolName);
  });

  it('preserves every file_apply_patch file in order', () => {
    const presentation = presentFlowerApproval(action({
      tool_name: 'file_apply_patch',
      summary: {
        label: 'Apply patch', effects: ['write'],
        targets: [{ kind: 'file', label: 'a.ts' }, { kind: 'file', label: 'b.ts' }],
      },
    }), copy);

    expect(presentation).toMatchObject({
      operationLabel: 'Apply patch',
      targets: ['a.ts', 'b.ts'],
    });
  });

  it('presents commands and their working directory separately', () => {
    const presentation = presentFlowerApproval(action({
      tool_name: 'command_run',
      summary: {
        label: 'Run shell command', command: 'pnpm test', description: 'Run the focused test suite',
        targets: [
          { kind: 'command', label: 'pnpm test' },
          { kind: 'working_directory', label: '/workspace' },
        ],
      },
    }), copy);

    expect(presentation).toMatchObject({
      operationLabel: 'Run shell command',
      command: 'pnpm test',
      description: 'Run the focused test suite',
      details: ['Working directory: /workspace'],
    });
    expect(presentation).not.toHaveProperty('risk');
  });

  it('presents network targets without internal kind prefixes', () => {
    const presentation = presentFlowerApproval(action({
      tool_name: 'web_fetch',
      summary: { label: 'Fetch page', targets: [{ kind: 'web_url', label: 'https://example.test/docs' }] },
    }), copy);

    expect(presentation).toMatchObject({
      operationLabel: 'Fetch page',
      targets: ['https://example.test/docs'],
    });
    expect(JSON.stringify(presentation)).not.toContain('web_url');
  });

  it('uses a safe generic fallback instead of an internal tool identifier', () => {
    const presentation = presentFlowerApproval(action({
      tool_name: 'internal.mutate_resource',
      summary: { label: 'internal.mutate_resource' },
    }), copy);

    expect(presentation.operationLabel).toBe('Execute requested action');
    expect(JSON.stringify(presentation)).not.toContain('internal.mutate_resource');
  });

  it('does not expose an internal dotted label from an otherwise unknown action', () => {
    const presentation = presentFlowerApproval(action({
      tool_name: 'custom_tool',
      summary: { label: 'internal.mutate_resource' },
    }), copy);

    expect(presentation.operationLabel).toBe('Execute requested action');
  });
});

it('owns tool classification and uses only declared risk facts', () => {
  expect(presentFlowerApproval(action({ tool_name: 'computer_click', summary: { label: 'Click', effects: ['write'] } }), copy))
    .toMatchObject({ operationKind: 'other' });
  expect(presentFlowerApproval(action({ tool_name: 'computer_click', summary: { label: 'Click', effects: ['write'] } }), copy).risk).toBeUndefined();
  expect(presentFlowerApproval(action({ tool_name: 'file_write', summary: { label: '', effects: ['write'], flags: ['open_world'] } }), copy))
    .toMatchObject({ operationKind: 'file', operationLabel: 'Edit file', risk: 'Outside workspace Changes files' });
  expect(presentFlowerApproval(action({ tool_name: 'command_run', summary: { label: '', command: 'rm file', risk: 'Declared risk' } }), copy).risk).toBe('Declared risk');
});

it('uses standalone operation copy independently of target position in a locale', () => {
  const presentation = presentFlowerApproval(action({ tool_name: 'file_write', summary: { label: '', targets: [{ kind: 'file', label: 'a.ts' }] } }),
    { ...copy, editFile: 'ファイルを編集' });
  expect(presentation.operationLabel).toBe('ファイルを編集');
  expect(presentation.targets).toEqual(['a.ts']);
});
