import { fromWireAIStopThreadResponse, toWireAIStopThreadRequest } from './ai';
import { RpcError } from '@floegence/floe-webapp-protocol';
import { freezeSideTurn } from '../../../../../../../flower_ui/src/sideConversation';
import { decodeSideAdmission, decodeSideFollowUp, throwSideStartFailure } from './sideConversation';
import { decodeSideDetail } from './sidePresentation';
import { redevenV1TypeIds } from '../typeIds';
import { describe, expect, it } from 'vitest';
import {
  fromWireAIEventNotify,
  toWireAISubmitRequestUserInputResponseRequest,
  toWireAISendUserTurnRequest,
} from './ai';

describe('Redeven v1 AI codec', () => {
  it('matches the Go first-turn request keys for UTF-8 drafts in both workspace modes', async () => {
    const draft = {
      nonce:'nonce', storage_generation:'gen', question:'Explain 🌧', staging_scope_id:'scope',
      passages:[{item_id:'item', source_sha256:'a'.repeat(64), reuse_snapshot:true, label:'Quote', text:'长沙'}],
      attachment_ids:['file-b', 'file-a'],
    };
    const copy = await freezeSideTurn('parent', draft);
    const fresh = await freezeSideTurn('parent', {...draft, context_only:true});
    expect(copy.client_request_id).toBe('side1-b08995ce1d84bf4f18f5b9a481ea691895650624c360e5bbd8e6896ec9a3571e');
    expect(fresh.client_request_id).toBe('side2-a62e4f777ff24bcfd77d0c341d4a132f9a58c2b7f78bf4d250969066e1fb7718');
  });

  it('binds side receipts and history to the requested destination', () => {
    const ack = {client_request_id:'first', kind:'start', turn_id:'turn'};
    const receipt = {parent_id:'parent', child_id:'child', first_turn_ack:ack};
    expect(decodeSideAdmission(receipt, 'parent', 'first')).toMatchObject(receipt);
    expect(() => decodeSideAdmission(receipt, 'other', 'first')).toThrow();
    expect(() => decodeSideAdmission(receipt, 'parent', 'later')).toThrow();
    expect(() => decodeSideFollowUp({...ack, thread_id:'other'}, 'child', 'first')).toThrow();
    expect(() => decodeSideDetail({thread:{thread_id:'child'},current:{thread_id:'other'},window:{}}, 'child', {runtimeID:'env',runtimeKind:'env_local',sourceLabel:'Env',targetLabels:[]})).toThrow('Unexpected side conversation baseline');
  });

  it('interprets a passage index only within a typed first-turn rejection', () => {
    const failure = (code: number, message: string) => new RpcError({typeId:redevenV1TypeIds.ai.startSideTurn,code,message});
    expect(() => throwSideStartFailure(failure(601601,'1'), 2)).toThrow(expect.objectContaining({status:409,code:'SIDE_PASSAGE_CHANGED',data:{passage_index:1}}));
    expect(() => throwSideStartFailure(failure(601602,''), 2)).toThrow(expect.objectContaining({status:403,code:'SIDE_CREATION_DISABLED'}));
    expect(() => throwSideStartFailure(failure(601604,'busy'), 0)).toThrow(expect.objectContaining({status:409,code:'SIDE_PARENT_WORKSPACE_BUSY'}));
    expect(() => throwSideStartFailure(failure(601603,'copy failed'), 0)).toThrow(expect.objectContaining({status:409,code:'SIDE_WORKING_FILES_NOT_PREPARED',message:'copy failed'}));
    for (const error of [failure(601601,'2'), failure(601601,'01'), failure(409,'1'), new Error('SIDE_PASSAGE_CHANGED')]) {
      expect(() => throwSideStartFailure(error, 2)).toThrow(error);
    }
  });

  it('passes Ask Flower context actions through sendUserTurn without permission material', () => {
    const req = toWireAISendUserTurnRequest({
      threadId: 'th_1',
      model: 'openai/gpt-5.5',
      input: {
        text: 'Review this directory',
        attachments: [],
        contextAction: {
          schema_version: 2,
          action_id: 'assistant.ask.flower',
          provider: 'flower',
          target: {
            target_id: 'current',
            locality: 'auto',
          },
          source: {
            surface: 'file_browser',
          },
          execution_context: {
            current_target_id: 'env_a',
            source_env_public_id: 'env_a',
            runtime_hint: 'auto',
            session_source: 'provider_environment',
          },
          context: [
            {
              kind: 'file_path',
              path: '/workspace/app',
              is_directory: true,
            },
          ],
          presentation: {
            label: 'Ask Flower',
            priority: 100,
          },
        },
      },
      options: {
        permissionType: 'approval_required',
      },
    });

    expect(req.input.context_action).toMatchObject({
      action_id: 'assistant.ask.flower',
      execution_context: {
        source_env_public_id: 'env_a',
      },
    });
    expect(JSON.stringify(req.input.context_action)).not.toContain('can_write');
    expect(JSON.stringify(req.input.context_action)).not.toContain('grant');
    expect(req.options?.permission_type).toBe('approval_required');
    expect(req.options).not.toHaveProperty('mode');
  });

  it('encodes reasoning selection in turn options', () => {
    const req = toWireAISendUserTurnRequest({
      threadId: 'th_reasoning',
      input: {
        text: 'Think carefully',
        attachments: [],
      },
      options: {
        permissionType: 'approval_required',
        reasoningSelection: { level: 'high', budget_tokens: 4096 },
      },
    });

    expect(req.options?.reasoning_selection).toEqual({
      level: 'high',
      budget_tokens: 4096,
    });
  });

  it('omits reasoning selection from turn options when no override is provided', () => {
    const req = toWireAISendUserTurnRequest({
      threadId: 'th_reasoning',
      input: {
        text: 'Use the thread default',
        attachments: [],
      },
      options: {
        permissionType: 'approval_required',
      },
    });

    expect(req.options).not.toHaveProperty('reasoning_selection');
  });

  it('encodes reasoning selection in input response options', () => {
    const req = toWireAISubmitRequestUserInputResponseRequest({
      threadId: 'th_reasoning',
      response: {
        promptId: 'prompt_1',
        answers: { next: { choiceId: 'continue' } },
      },
      input: {
        text: '',
        attachments: [],
      },
      options: {
        permissionType: 'approval_required',
        reasoningSelection: { level: 'high' },
      },
    });

    expect(req.options?.reasoning_selection).toEqual({ level: 'high' });
  });

  it('omits reasoning selection from input response options when no stored selection is provided', () => {
    const req = toWireAISubmitRequestUserInputResponseRequest({
      threadId: 'th_reasoning',
      response: {
        promptId: 'prompt_1',
        answers: { next: { choiceId: 'continue' } },
      },
      input: {
        text: '',
        attachments: [],
      },
      options: {
        permissionType: 'approval_required',
      },
    });

    expect(req.options).not.toHaveProperty('reasoning_selection');
  });

	it('preserves request_user_input tool_name in realtime waiting prompts', () => {
		const event = fromWireAIEventNotify({
      event_type: 'thread_state',
      endpoint_id: 'env-1',
      thread_id: 'thread-1',
      turn_id: 'turn-1',
      run_id: 'run-1',
      at_unix_ms: 1000,
      run_status: 'waiting_user',
			waiting_prompt: {
				prompt_id: 'prompt-1',
				message_id: 'message-1',
				tool_id: 'tool-1',
				tool_name: 'ask_user',
				reasoning_selection: { level: 'high' },
				questions: [{
					id: 'next_step',
          header: 'Need input',
          question: 'Choose the next step.',
          is_secret: false,
          response_mode: 'select',
          choices: [{ choice_id: 'continue', label: 'Continue', kind: 'select' }],
        }],
      },
    });

		expect(event?.waitingPrompt).toEqual(expect.objectContaining({
			promptId: 'prompt-1',
			messageId: 'message-1',
			toolId: 'tool-1',
			toolName: 'ask_user',
			reasoningSelection: { level: 'high' },
		}));
		expect(event?.turnId).toBe('turn-1');
	});

  it('decodes thread run error codes from realtime events', () => {
    const event = fromWireAIEventNotify({
      event_type: 'thread_state',
      endpoint_id: 'env-1',
      thread_id: 'thread-1',
      run_id: 'run-1',
      at_unix_ms: 1000,
      run_status: 'failed',
      run_error_code: 'provider_auth_failed',
      run_error: 'The selected AI provider rejected the saved credentials.',
    });

    expect(event?.runStatus).toBe('failed');
    expect(event?.runErrorCode).toBe('provider_auth_failed');
    expect(event?.runError).toBe('The selected AI provider rejected the saved credentials.');
  });

});

 it('preserves exact stop target and stable action identity on the RPC wire', () => {
  expect(toWireAIStopThreadRequest({ threadId: ' thread ', expectedTurnId: 'turn', expectedRunId: 'run', clientRequestId: 'stop-action' }))
    .toEqual({ thread_id: 'thread', expected_turn_id: 'turn', expected_run_id: 'run', client_request_id: 'stop-action' });
 });
it('preserves frozen descendant identities and partial evidence on the Stop RPC', () => {
  const target = { threadId: 'leaf', turnId: 'turn', runId: 'run' };
  const wire = { thread_id: 'leaf', turn_id: 'turn', run_id: 'run' };
  expect(toWireAIStopThreadRequest({ threadId: 'root', clientRequestId: 'click', subtree: { threadId: 'root', requestKey: 'key', targets: [target] } }).subtree)
    .toEqual({ thread_id: 'root', request_key: 'key', targets: [wire] });
  expect(fromWireAIStopThreadResponse({ ok: false, status: 'partial', result: { admitted: [wire], suppressed: null, already_ended: null } }))
    .toEqual({ ok: false, status: 'partial', result: { admitted: [target], suppressed: [], alreadyEnded: [] } });
});
