import { describe, expect, it } from 'vitest';
import type { RuntimeFlowerRequestMethod } from '../shared/runtimeFlowerIPC';
import { isRuntimeFlowerReadinessPath, runtimeFlowerMethodAllowed, runtimeFlowerPath } from './runtimeFlowerRoutes';

const base = '/_redeven_proxy/api/ai/computer';

it('allows system-only discovery on exactly one conversation without expanding other routes', () => {
  const list = base + '/candidates?thread_id=thread-1';
  for (const suffix of ['', '&browser_source=system']) {
    expect(runtimeFlowerPath(list + suffix)).toBe(list + suffix);
    expect(runtimeFlowerMethodAllowed(list + suffix, 'GET')).toBe(true);
    expect(runtimeFlowerMethodAllowed(list + suffix, 'POST')).toBe(false);
  }
  for (const suffix of ['&browser_source=managed', '&browser_source=', '&browser_source=system&browser_source=system',
    '&browser_source=system&thread_id=other', '&browser_source=system&cdp_url=other']) {
    expect(() => runtimeFlowerPath(list + suffix)).toThrow();
  }
  expect(() => runtimeFlowerPath(base + '/candidates?browser_source=system')).toThrow();
  expect(() => runtimeFlowerPath(base + '/access?thread_id=thread-1&browser_source=system')).toThrow();
});

it('opens either immutable image reference scoped to one published item', () => {
  for (const resource of [`${'a'.repeat(64)}/png`, `locator/${'b'.repeat(64)}`]) {
    const path = `/_redeven_proxy/api/ai/threads/thread-1/tool-media/${resource}`;
    const scoped = path + '?item_id=tool%3Aturn%3Acall';
    expect(runtimeFlowerPath(scoped)).toBe(scoped);
    expect(runtimeFlowerMethodAllowed(scoped, 'GET')).toBe(true);
    expect(runtimeFlowerMethodAllowed(scoped, 'POST')).toBe(false);
    for (const suffix of ['?item_id=', '?item_id=one&item_id=two', '?thread_id=another']) expect(() => runtimeFlowerPath(path + suffix)).toThrow();
  }
});

it('keeps side operations bound to exact parent and child paths', () => {
  const side = '/_redeven_proxy/api/ai/threads/parent/side';
  for (const [suffix, method] of [['?limit=20&cursor=child', 'GET'], ['/start', 'POST'], ['/child/stream', 'GET'], ['/child/history-page', 'POST'], ['/child/turns', 'POST'], ['/child?force=true', 'DELETE']] as const) {
    const path = side + suffix;
    expect(runtimeFlowerPath(path)).toBe(path);
    for (const candidate of ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'] as const) expect(runtimeFlowerMethodAllowed(path, candidate)).toBe(candidate === method);
  }
  const deletion = side + '/deletion';
  for (const action of ['reading-page', 'reading-locate', 'reading-details', 'reading-controls', 'retry', 'resume']) {
    const path = `${side}/child/${action}`;
    expect(runtimeFlowerPath(path)).toBe(path);
    expect(runtimeFlowerMethodAllowed(path, 'POST')).toBe(true);
    expect(runtimeFlowerMethodAllowed(path, 'GET')).toBe(false);
    expect(() => runtimeFlowerPath(path + '?thread=other')).toThrow();
  }
  for (const action of ['reading-children', 'reading-stop-scope']) expect(() => runtimeFlowerPath(`${side}/child/${action}`)).toThrow();
  expect(runtimeFlowerPath(deletion)).toBe(deletion);
  for (const method of ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'] as const) expect(runtimeFlowerMethodAllowed(deletion, method)).toBe(method === 'GET' || method === 'POST');
  for (const suffix of ['?limit=-1', '?limit=101', '?cursor=1&cursor=2', '/child/fork', '/child/side/start', '/start/history', '/deletion/history', '/deletion?force=true', '/deletion?scope=abc', '/child%2Fother/turns']) expect(() => runtimeFlowerPath(side + suffix)).toThrow();
});

it('routes model profile transfers only to the exact POST endpoint', () => {
  const path = '/_redeven_proxy/api/ai/model-profile';
  expect(runtimeFlowerPath(path)).toBe(path);
  for (const method of ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'] as const) expect(runtimeFlowerMethodAllowed(path, method)).toBe(method === 'POST');
  for (const suffix of ['?environment=other', '/apply']) expect(() => runtimeFlowerPath(path + suffix)).toThrow();
});

it.each(['history', 'history-page', 'history-item', 'history-body', 'history-release', 'turn-error', 'reading-page', 'reading-details', 'reading-locate', 'reading-children', 'reading-controls', 'reading-stop-scope', 'activity-structure', 'activity-field', 'activity-value'])('allows only exact POST %s reads', suffix => {
  const path = `/_redeven_proxy/api/ai/threads/thread-1/${suffix}`;
  expect(runtimeFlowerPath(path)).toBe(path);
  for (const method of ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'] as const) expect(runtimeFlowerMethodAllowed(path, method)).toBe(method === 'POST');
  for (const extra of ['?source=other', '/child']) expect(() => runtimeFlowerPath(path + extra)).toThrow();
});

it.each(['resume', 'composer-prediction'])('admits %s only as an exact POST on a single thread', action => {
  const path = `/_redeven_proxy/api/ai/threads/thread-1/${action}`;
  expect(runtimeFlowerPath(path)).toBe(path);
  for (const method of ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'] as const) expect(runtimeFlowerMethodAllowed(path, method)).toBe(method === 'POST');
  for (const suffix of ['?force=true', '/child']) expect(() => runtimeFlowerPath(path + suffix)).toThrow();
});

it('scopes the command inventory and stop to exact routes and methods', () => {
  const inventory = '/_redeven_proxy/api/ai/threads/thread-1/commands';
  const stop = inventory + '/run-1/process-1';
  expect(runtimeFlowerMethodAllowed(inventory, 'GET')).toBe(true);
  expect(runtimeFlowerMethodAllowed(inventory, 'DELETE')).toBe(false);
  expect(runtimeFlowerMethodAllowed(stop, 'DELETE')).toBe(true);
  expect(runtimeFlowerMethodAllowed(stop, 'GET')).toBe(false);
  expect(() => runtimeFlowerPath(stop + '?all=1')).toThrow();
  const read = '/_redeven_proxy/api/ai/runs/run-1/terminal/process-1/read?after_seq=1';
  expect(runtimeFlowerMethodAllowed(read + '&thread_id=thread-1', 'GET')).toBe(true);
  expect(() => runtimeFlowerPath(read + '&thread_id=thread-1&thread_id=thread-2')).toThrow();
});

it('admits only an exact POST for directory creation', () => {
  const path = '/_redeven_proxy/api/fs/mkdir';
  expect(runtimeFlowerPath(path)).toBe(path);
  for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const) expect(runtimeFlowerMethodAllowed(path, method)).toBe(method === 'POST');
  for (const suffix of ['?environment=other', '/child']) expect(() => runtimeFlowerPath(path + suffix)).toThrow();
});

it('allows only exact scoped directory favorites item operations', () => {
  const path = '/_redeven_proxy/api/fs/directory_favorites';
  expect(runtimeFlowerPath(path)).toBe(path);
  for (const method of ['GET', 'PUT', 'DELETE'] as const) expect(runtimeFlowerMethodAllowed(path, method)).toBe(true);
  for (const method of ['POST', 'PATCH'] as const) expect(runtimeFlowerMethodAllowed(path, method)).toBe(false);
  for (const suffix of ['?user=other', '?environment=other', '/child']) expect(() => runtimeFlowerPath(path + suffix)).toThrow();
});

it('allows only scoped GET/PATCH for personal conversation preferences without caller identity queries', () => {
  const path = '/_redeven_proxy/api/ai/conversation_preferences';
  expect(runtimeFlowerPath(path)).toBe(path);
  expect(runtimeFlowerMethodAllowed(path, 'GET')).toBe(true);
  expect(runtimeFlowerMethodAllowed(path, 'PATCH')).toBe(true);
  for (const method of ['POST', 'PUT', 'DELETE'] as const) expect(runtimeFlowerMethodAllowed(path, method)).toBe(false);
  for (const query of ['?user_public_id=other', '?endpoint_id=other', '?revision=1']) expect(() => runtimeFlowerPath(path + query)).toThrow();
});

it('allows only read-only, single-origin source icon requests', () => {
  const path = '/_redeven_proxy/api/flower/source-icon?origin=https%3A%2F%2Fexample.com';
  expect(runtimeFlowerPath(path)).toBe(path);
  expect(runtimeFlowerMethodAllowed(path, 'GET')).toBe(true);
  expect(runtimeFlowerMethodAllowed(path, 'POST')).toBe(false);
  for (const suffix of ['', '?origin=', '?origin=a&origin=b', '?origin=a&extra=1']) {
    expect(() => runtimeFlowerPath('/_redeven_proxy/api/flower/source-icon' + suffix)).toThrow();
  }
});

describe('Redi admitted attachment preview routes', () => {
  const upload = '/_redeven_proxy/api/ai/uploads/upl_preview';
  it.each(['turn_id=turn_1', 'turn_id=turn_1&side_parent_id=parent', 'queue_id=queue%3Arequest-second'])('allows scoped GET previews: %s', scope => {
    const path = `${upload}?thread_id=thread_1&${scope}&preview=1`;
    expect(runtimeFlowerPath(path)).toBe(path);
    expect(runtimeFlowerMethodAllowed(path, 'GET')).toBe(true);
    expect(runtimeFlowerMethodAllowed(path, 'DELETE')).toBe(false);
  });
  it.each([
    'preview=1', 'thread_id=thread_1&preview=1', 'thread_id=thread_1&turn_id=turn_1',
    'thread_id=thread_1&turn_id=turn_1&queue_id=queue_1&preview=1',
    'thread_id=thread_1&turn_id=turn_1&preview=1&preview=1',
    'thread_id=thread_1&thread_id=thread_2&turn_id=turn_1&preview=1',
    'thread_id=thread_1&turn_id=turn_1&preview=0',
    'thread_id=thread_1&turn_id=turn_1&preview=1&secret=x',
    'thread_id=thread_1&queue_id=&preview=1',
    'thread_id=thread_1&queue_id=queue_1&side_parent_id=parent&preview=1',
    'thread_id=thread_1&turn_id=turn_1&side_parent_id=parent&side_parent_id=other&preview=1',
    'thread_id=thread_1&queue_id=queue%3Arequest%0Asecond&preview=1',
  ])('rejects incomplete or ambiguous preview scope: %s', query => {
    expect(() => runtimeFlowerPath(`${upload}?${query}`)).toThrow();
  });
});

describe('Redi model directory routes', () => {
  it.each(['', '?mode=baseline'])('allows a read-only directory query: %s', query => {
    const path = '/_redeven_proxy/api/ai/models' + query;
    expect(runtimeFlowerPath(path)).toBe(path);
    expect(runtimeFlowerMethodAllowed(path, 'GET')).toBe(true);
    expect(runtimeFlowerMethodAllowed(path, 'POST')).toBe(false);
  });
  it.each(['?mode=full', '?mode=baseline&mode=baseline', '?mode=baseline&secret=x', '?mode=%62aseline', '?other=x'])('rejects an unsupported directory query: %s', query => {
    expect(() => runtimeFlowerPath('/_redeven_proxy/api/ai/models' + query)).toThrow();
  });
});

describe('Desktop computer management routes', () => {
  it('bounds browser installation to declared methods without queries or child routes', () => {
    const path = '/_redeven_proxy/api/browser/installation';
    expect(runtimeFlowerPath(path)).toBe(path);
    for (const method of ['GET', 'PUT', 'POST', 'PATCH', 'DELETE'] as const) {
      expect(runtimeFlowerMethodAllowed(path, method)).toBe(['GET', 'PUT', 'POST'].includes(method));
    }
    for (const suffix of ['?source=upload', '/chunk', '#fragment']) expect(() => runtimeFlowerPath(path + suffix)).toThrow();
  });

  it('allows bounded file previews with exactly one path and the inert preview flag', () => {
    const path = '/_redeven_proxy/api/fs/file?path=%2Fproject%2Freport.html&preview=1';
    expect(runtimeFlowerPath(path)).toBe(path);
    expect(runtimeFlowerMethodAllowed(path, 'GET')).toBe(true);
    expect(runtimeFlowerMethodAllowed(path, 'POST')).toBe(false);
    for (const suffix of ['&inline=1','&text_offset=0','&text_offset=104857600']) expect(runtimeFlowerPath(path + suffix)).toBe(path + suffix);
    for (const suffix of ['&inline=0','&inline=1&text_offset=0','&text_offset=-1','&text_offset=0&text_offset=1','&text_offset=9007199254740992']) expect(() => runtimeFlowerPath(path + suffix)).toThrow();
    for (const suffix of ['?path=x', '?path=x&preview=0', '?path=x&preview=1&preview=1', '?path=x&preview=1&secret=y']) {
      expect(() => runtimeFlowerPath('/_redeven_proxy/api/fs/file' + suffix)).toThrow();
    }
  });
  it.each<[string, RuntimeFlowerRequestMethod[]]>([
    ['/environment', ['GET']], ['/desktop/verify', ['POST']], ['/candidates', ['POST']], ['/candidates?thread_id=thread-1', ['GET']], ['/select', ['POST']], ['/reveal', ['POST']],
    ['/targets', ['GET']], ['/tabs', ['POST']], ['/disconnect', ['POST']],
    ['/target?thread_id=thread-1', ['GET']], ['/target', ['PUT']],
    ['/access?thread_id=thread-1', ['GET', 'PUT']],
    ['/managed/browser', ['GET', 'PUT', 'POST']],
    ['/managed/profiles', ['GET', 'POST']], ['/managed/tabs?profile_id=profile-1', ['GET']],
    ['/extension/setup', ['POST']], ['/extension/open', ['POST']], ['/extension/status', ['GET']],
    ['/extension/tabs?profile_id=profile-1', ['GET']],
  ])('admits %s only through its declared methods', (suffix, methods) => {
    const path = base + suffix;
    expect(runtimeFlowerPath(path)).toBe(path);
    for (const method of ['GET', 'PUT', 'POST', 'PATCH', 'DELETE'] as const) {
      expect(runtimeFlowerMethodAllowed(path, method)).toBe(methods.includes(method));
    }
  });

  it.each([
    '/environment?thread_id=a', '/desktop/verify?command=id', '/desktop/verify/extra', '/candidates?thread_id=', '/candidates?thread_id=a&thread_id=b', '/candidates?thread_id=a&cdp_url=x', '/select?thread_id=a', '/reveal?target_id=a',
    '/access', '/access?thread_id=', '/access?thread_id=a&thread_id=b',
    '/access?thread_id=a&target_id=b', '/access?thread_id=%20',
    '/access?thread_id=' + 'a'.repeat(513), '/target?profile_id=a',
    '/target?thread_id=a#fragment', '/targets?thread_id=a',
    '/managed/browser?source=upload', '/managed/browser/chunk',
    '/managed/tabs', '/managed/tabs?profile_id=', '/managed/tabs?profile_id=a&profile_id=b',
    '/extension/tabs?profile_id=a&command=Network.getCookies',
    '/extension/cdp', '/extension/cookies', '/targets/arbitrary',
  ])('rejects undeclared or ambiguous requests: %s', suffix => {
    expect(() => runtimeFlowerPath(base + suffix)).toThrow();
  });

  it('retains bounded private media and existing conversation routes', () => {
    const frame = base + '/private-frame?observer_id=o&viewer_revision=2&thread_id=t&interaction_id=i&frame_id=3';
    expect(runtimeFlowerPath(frame)).toBe(frame);
    expect(runtimeFlowerMethodAllowed(frame, 'GET')).toBe(true);
    expect(runtimeFlowerMethodAllowed(frame, 'POST')).toBe(false);
    expect(() => runtimeFlowerPath(frame + '&frame_id=4')).toThrow();
    expect(runtimeFlowerMethodAllowed('/_redeven_proxy/api/ai/threads/t/pin-position', 'PATCH')).toBe(true);
    expect(runtimeFlowerMethodAllowed('/_redeven_proxy/api/ai/threads/t/pin-position', 'POST')).toBe(false);
    expect(runtimeFlowerMethodAllowed('/_redeven_proxy/api/ai/threads/t?force=true', 'DELETE')).toBe(true);
    expect(runtimeFlowerMethodAllowed('/_redeven_proxy/api/ai/threads/t', 'DELETE')).toBe(false);
    expect(() => runtimeFlowerPath('/_redeven_proxy/api/ai/threads/t?force=false')).toThrow();
  });
});


describe('Redi extensions management routes', () => {
  it('admits encoded runtime-configured catalog ids through the read-only route', () => {
    const path = '/_redeven_proxy/api/ai/agent-plugins/catalog?id=configured%3Ateam';
    expect(runtimeFlowerPath(path)).toBe(path);
    expect(runtimeFlowerMethodAllowed(path, 'GET')).toBe(true);
    expect(runtimeFlowerMethodAllowed(path, 'POST')).toBe(false);
  });
  it.each<[string, RuntimeFlowerRequestMethod[]]>([
    ['agent-plugins', ['GET', 'PUT', 'DELETE']], ['agent-plugins/prepare', ['POST']], ['agent-plugins/commit', ['POST']], ['agent-plugins/check', ['POST']], ['agent-plugins/credentials', ['PUT']], ['agent-plugins/sources', ['POST', 'DELETE']], ['agent-plugins/operation?id=operation', ['GET']], ['agent-plugins/catalog?id=source', ['GET']],
    ['agent-plugins/official/install', ['POST']],
    ['mcp', ['GET', 'PUT', 'DELETE']], ['mcp/check', ['POST']],
    ['skills', ['GET', 'POST', 'DELETE']], ['skills/sources', ['GET']], ['skills/reload', ['POST']],
    ['skills/toggles', ['PUT']], ['skills/reinstall', ['POST']], ['skills/import/github', ['POST']], ['skills/import/github/validate', ['POST']],
    ['skills/browse/tree?skill_path=%2Fskills%2Freview&dir=', ['GET']], ['skills/browse/file?skill_path=%2Fskills%2Freview&file=SKILL.md', ['GET']],
  ])('allows only the declared methods for %s', (suffix, methods) => {
    const path = '/_redeven_proxy/api/ai/' + suffix;
    expect(runtimeFlowerPath(path)).toBe(path);
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const) expect(runtimeFlowerMethodAllowed(path, method)).toBe(methods.includes(method));
  });
  it.each(['agent-plugins/catalog', 'agent-plugins/operation?id=x&id=y', 'agent-plugins/catalog?id=x&extra=y', 'agent-plugins/unknown', 'mcp?secret=x', 'mcp/arbitrary', 'skills/browse/tree?skill_path=x&dir=&dir=y', 'skills/browse/file?skill_path=x&file=y&encoding=base64', 'skills/browse/file?file=x', 'skills/browse/tree?skill_path=&dir=', 'skills/browse/tree?skill_path=x&dir=' + 'x'.repeat(8193)])('rejects undeclared extension paths and queries: %s', suffix => {
    expect(() => runtimeFlowerPath('/_redeven_proxy/api/ai/' + suffix)).toThrow();
  });
});

describe('Independent context compaction route', () => {
  it('allows only the exact POST path', () => {
    const path = '/_redeven_proxy/api/ai/threads/thread-1/context/compact';
    expect(runtimeFlowerPath(path)).toBe(path);
    expect(runtimeFlowerMethodAllowed(path, 'POST')).toBe(true);
    expect(runtimeFlowerMethodAllowed(path, 'GET')).toBe(false);
    for (const suffix of ['/extra', '?force=true', '/']) expect(() => runtimeFlowerPath(path + suffix)).toThrow();
  });
});


describe('Local account lifecycle routes', () => {
  it('admits only the read-only status and explicit retry actions', () => {
    const accounts = '/_redeven_proxy/api/ai/auth/chatgpt/accounts';
    const retry = '/_redeven_proxy/api/ai/auth/chatgpt/retry';
    expect(runtimeFlowerPath(accounts)).toBe(accounts);
    expect(runtimeFlowerMethodAllowed(accounts, 'GET')).toBe(true);
    expect(runtimeFlowerMethodAllowed(accounts, 'POST')).toBe(false);
    expect(runtimeFlowerMethodAllowed(retry, 'POST')).toBe(true);
    expect(runtimeFlowerMethodAllowed(retry, 'GET')).toBe(false);
    const remove = '/_redeven_proxy/api/ai/auth/chatgpt/remove';
    expect(runtimeFlowerPath(remove)).toBe(remove);
    expect(runtimeFlowerMethodAllowed(remove, 'POST')).toBe(true);
    expect(runtimeFlowerMethodAllowed(remove, 'DELETE')).toBe(false);
    expect(runtimeFlowerMethodAllowed(remove, 'GET')).toBe(false);
    for (const path of [accounts + '?token=x', accounts + '/x', retry + '?account_id=x']) expect(() => runtimeFlowerPath(path)).toThrow();
  });
});

it('allows exact queue edit and canonical reference commands only through declared methods', () => {
  for (const [path, method] of [
    ['/_redeven_proxy/api/ai/threads/thread/queue/queue%3Afirst', 'PATCH'],
    ['/_redeven_proxy/api/ai/threads/thread/reference-open-target', 'POST'],
  ] as const) {
    expect(runtimeFlowerPath(path)).toBe(path);
    expect(runtimeFlowerMethodAllowed(path, method)).toBe(true);
    expect(runtimeFlowerMethodAllowed(path, 'PUT')).toBe(false);
    expect(() => runtimeFlowerPath(path + '?path=arbitrary')).toThrow();
  }
});


it('allows parent-scoped child input only through the exact POST route', () => {
  const path = '/_redeven_proxy/api/ai/threads/parent/subagents/child/input';
  expect(runtimeFlowerMethodAllowed(path, 'POST')).toBe(true);
  for (const method of ['GET', 'PUT', 'PATCH', 'DELETE'] as const) expect(runtimeFlowerMethodAllowed(path, method)).toBe(false);
  for (const suffix of ['?force=true', '/extra', '/']) expect(() => runtimeFlowerPath(path + suffix)).toThrow();
});

it('allows full event reads only through the recipient POST route', () => {
 const path = '/_redeven_proxy/api/ai/threads/parent/subagent-events';
 expect(runtimeFlowerMethodAllowed(path, 'POST')).toBe(true);
 for (const method of ['GET', 'PUT', 'PATCH', 'DELETE'] as const) expect(runtimeFlowerMethodAllowed(path, method)).toBe(false);
 for (const suffix of ['?target=other', '/extra', '/']) expect(() => runtimeFlowerPath(path + suffix)).toThrow();
});


it('restricts readiness control to exact routes and methods without queries', () => {
  for (const suffix of ['', '/stop', '/retry']) {
    const path = '/_redeven_proxy/api/ai/readiness' + suffix;
    expect(isRuntimeFlowerReadinessPath(path)).toBe(true);
    expect(runtimeFlowerPath(path)).toBe(path);
    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const) {
      expect(runtimeFlowerMethodAllowed(path, method)).toBe(method === (suffix ? 'POST' : 'GET'));
    }
    expect(() => runtimeFlowerPath(path + '?extra=1')).toThrow();
    expect(isRuntimeFlowerReadinessPath(path + '?extra=1')).toBe(false);
    expect(isRuntimeFlowerReadinessPath(path + '/unknown')).toBe(false);
  }
});

it('admits Goal mutations only through the declared POST route', () => {
  const path = '/_redeven_proxy/api/ai/thread-goal';
  expect(runtimeFlowerPath(path)).toBe(path);
  for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const) {
    expect(runtimeFlowerMethodAllowed(path, method)).toBe(method === 'POST');
  }
  for (const suffix of ['?thread_id=t', '/extra', '#fragment']) expect(() => runtimeFlowerPath(path + suffix)).toThrow();
});

it('allows authenticated staging binding only on the exact scope route', () => {
 const path = '/_redeven_proxy/api/ai/upload-staging-scopes/scope-1';
 for (const method of ['GET','POST','PUT','PATCH','DELETE'] as const) expect(runtimeFlowerMethodAllowed(path,method)).toBe(method === 'PATCH' || method === 'DELETE');
 expect(() => runtimeFlowerPath(path+'/extra')).toThrow();
});

describe('Redi saved tool preview route', () => {
  it('allows only the bounded read request route', () => {
    const path = '/_redeven_proxy/api/ai/threads/thread/tool-preview';
    expect(runtimeFlowerPath(path)).toBe(path);
    expect(runtimeFlowerMethodAllowed(path, 'POST')).toBe(true);
    expect(runtimeFlowerMethodAllowed(path, 'GET')).toBe(false);
    for (const suffix of ['?tool_id=call', '/child', '#fragment']) expect(() => runtimeFlowerPath(path + suffix)).toThrow();
  });
});

 it('allows scoped task file reads and rejects ambiguous download queries',()=>{
  const root='/_redeven_proxy/api/ai/threads/thread-one';
  for(const path of [root+'/task-files',root+'/task-files?cursor=next',root+'/task-file-content?path=%2Fproject%2Freport.pdf&kind=delivered&offset=0']){expect(runtimeFlowerPath(path)).toBe(path);expect(runtimeFlowerMethodAllowed(path,'GET')).toBe(true)}
  expect(runtimeFlowerMethodAllowed(root+'/task-files','DELETE')).toBe(true);
  expect(runtimeFlowerMethodAllowed(root+'/task-files?cursor=next','DELETE')).toBe(false);
  for(const suffix of ['?path=x&kind=working&offset=-1','?path=x&path=y&kind=working&offset=0','?path=x&kind=unknown&offset=0','?path=x&kind=working&offset=0&extra=1'])expect(()=>runtimeFlowerPath(root+'/task-file-content'+suffix)).toThrow();
 });


it('allows only bounded read-only conversation material requests', () => {
  const path = '/_redeven_proxy/api/ai/threads/thread-1/task-materials';
  for (const suffix of ['', '?cursor=opaque']) {
    expect(runtimeFlowerPath(path + suffix)).toBe(path + suffix);
    for (const method of ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'] as const)
      expect(runtimeFlowerMethodAllowed(path + suffix, method)).toBe(method === 'GET');
  }
  for (const suffix of ['/child', '?user=other', '?cursor=a&cursor=b', '#fragment'])
    expect(() => runtimeFlowerPath(path + suffix)).toThrow();
});

 it.each(['thread-1', 'parent/side/child'])('bounds message revision reads and commands to %s and exact methods', thread => {
  const path = `/_redeven_proxy/api/ai/threads/${thread}/message-edit`;
  expect(runtimeFlowerPath(path)).toBe(path);
  for (const method of ['GET','POST','PATCH','PUT','DELETE'] as const) expect(runtimeFlowerMethodAllowed(path,method)).toBe(method === 'GET' || method === 'POST');
  const history = path + '?revision_request_key=edit-message%3Arevision';
  expect(runtimeFlowerPath(history)).toBe(history);
  expect(runtimeFlowerMethodAllowed(history,'GET')).toBe(true);
  expect(runtimeFlowerMethodAllowed(history,'POST')).toBe(false);
  for (const suffix of ['/child','?revision_request_key=','?revision_request_key=a&revision_request_key=b','?revision_request_key=a&other=b','?other=a']) expect(() => runtimeFlowerPath(path + suffix)).toThrow();
 });
