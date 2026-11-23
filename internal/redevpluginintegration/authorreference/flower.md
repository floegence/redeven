# Using Flower in a Redeven plugin

Choose the history lifetime, whose conversation the user needs, and whether to
draw your own interface. A business Agent can work entirely inside its plugin;
it needs no access to the user's Flower library. No host source or second server
is needed. The examples use a ready plugin bridge and the installed SDK:

```ts
import { createAgentClient } from "@floegence/redevplugin-ui/agent-conversation";
const client = createAgentClient(bridge, { capabilityBinding: "agent" });
const agent = await client.openAgent("assistant");
```

Copy the returned `binding` into manifest `capability_bindings` and package
`agents.json` at the bundle root, e.g. `[{"id":"assistant","instructions":"Help the user.","methods":[]}]`.
The profile's `methods` are callbacks the Agent may use, not bridge declarations.
Use `bindAgent` only for a profile edited at runtime, with its known revision.

## Choose the smallest set of methods

All rows use `agent.conversation.role.open` for the setup above. Each name in
backticks below is an **additional** method suffix under `agent.conversation.`.
Pass the full method name to this guide's `method` argument and copy its returned
declaration into manifest `methods`. Inspect its current permissions and any
confirmation requirement there. Declaring a method does not grant it.

| User action | Additional methods for exactly this action | Call after setup |
| --- | --- | --- |
| One text reply, no tools or saved chat | `client.execute` | `const { text } = await agent.temporary.reply({ text: prompt })` |
| Multi-turn chat in this window, including waiting for a reply and ending the chat | `open`, `send`, `result`, `events.read`, `close` | `const thread = await agent.threads.create({ key, lifetime: "temporary" })` |
| Save and reopen the plugin's own chat, including waiting for a reply | `open`, `send`, `result`, `observe` | `const thread = await agent.threads.create({ key })` |
| Show one user-selected native chat, read only | `pick`, `history`, `body`, `window` | `const thread = await agent.threads.pick({ access: "read" })` |
| Continue one selected chat | same selected-read routes if displaying history; `pick`, `send`, `result`, `window` for sending and waiting | `const thread = await agent.threads.pick({ access: "continue" })` |
| Browse, open and display the authorized native library | `threads`, `library.list`, `locate`, `library.messages`, `library.body`, `library.window` | `const page = await agent.threads.list({ agent: "host", limit: 30 });` then `await agent.threads.open(id)` |

For the two multi-turn rows, choose a stable business `key`. Reopening the same
key reconnects in the same window. With the default (saved) lifetime, reopening
also works after window close. Keep a temporary handle across panel changes;
`await thread.close()` or closing its owning window ends it. A closed handle
cannot be revived. Handle `isConversationClosed(error)` and discard it. A
network error alone is not closure. Closing a saved handle does not delete it.

```ts
// Persist requestId before sending if you need to recover after a disconnect.
const sent = await thread.send(prompt, { requestId });
const answer = await sent.result({ signal });
if (answer.status === "completed") showAnswer(answer.text);
```

Waiting must work even when the answer is not immediately ready: include the
observation method in the table. After losing the response, use
`thread.findSend(requestId).result()` on the same conversation; never send again
to read. Aborting `signal` stops waiting. To cancel the original send, declare
`cancel_send` (or `library.cancel_send` for library threads) and call `sent.cancel()`.

For a selected conversation, cancellation returns `null`; return to the plugin
without an error or a substitute selection. To render history on either origin:

```ts
if (thread) {
  const page = await thread.history({ limit: 30 });
  render(page.items); // Use nextCursor for more pages; body(item.id) for full text.
  for await (const view of thread.watch({ signal })) render(view.items);
}
```

Listing the native library reads existing and future native conversations in
this environment. Prefer the picker for a single conversation. To send on a
library thread add `library.send` and `library.result`; it waits via
`library.window`. Reading does not authorize sending, management or file bytes.
Original attachment bytes use `attachment` or `library.attachment` and their
separate grant. Revocation requires fresh access; an ID never grants access.

## Models, interface and debugging

For **this send**, declare `models`, use `await agent.models.list()` to offer the
available models and supported reasoning levels, then `thread.send(prompt,
{ requestId, model, effort })`. To change **defaults for new chats or one-shot
replies**, read `binding.describe` via `client.read`, then apply `preferences.patch`
via `client.write` with the observed `expected_revision`; reread on conflict.
An empty `model_id` clears the override and follows the host default.
For example, after the user chooses a supported `model` and `level`:

```ts
import { AgentConversationClient } from "@floegence/redevplugin-ui/agent-conversation";
const api = new AgentConversationClient(bridge);
const scope = { binding_id: agent.binding.binding_id, protocol: agent.binding.client_protocol };
const { output_json } = await api.clientRead({ ...scope, operation: "binding.describe", input_json: "{}" });
const prefs = JSON.parse(output_json).conversation_preferences;
await api.clientWrite({ ...scope, operation: "preferences.patch", input_json: JSON.stringify({
  expected_revision: prefs.revision, model_id: model,
  reasoning: { model_id: model, selection: { level } },
}) });
```

Alternatively use `agent.reviewConfiguration({ area: "models", conversation })`
with `configure` for the exact plugin conversation. `cancelled` is normal;
`saved` confirms the change. A timeout is neither. Keep credentials in the host.

For the official interface, open a typed plugin conversation with
`const conversation = await agent.conversations.open({ key })` (same `open`
route and lifetime choices). Pass it to `await agent.mount(container, conversation)`
or to the configuration panel above. Declare only routes used by enabled controls
(see the SDK reference). Detaching the view does not stop a turn.
For a custom interface use `history`, `watch`, and `body` as above.

In a draft, check `preview_inspection` and `preview.latest_rejection` for the
actual artifact, instance and method. Fix missing declarations in source.
The preview can use its own conversations and the configured models without
installation permission review. Resource selection and host confirmations
still apply. Report policy restrictions and unavailable models as observed.
Installation requires separate consent. Verify the actual user action.
