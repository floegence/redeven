---
type: Product Architecture
title: Project message channels
tags: [projects, flower, permissions, channels]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

Connect GitHub or Feishu from the Project conversation header, without a public endpoint or startup file. A [manager](project-management.md) can prepare settings, not authorize an account. Inbox access grants no execution. Document answers, development and receipts require separate consent.

# Contract

## In-product setup

The personal Environment owner may reuse a verified account across Projects, explicitly choosing a source, allowed people and an active recipient on each connection. Resolve names to platform identifiers before saving. Validate the live session before verification and again at commit. Use fixed platform API origins, no HTTP redirects and bounded timeouts. The browser never receives stored credentials. Project schema v13 keeps accounts encrypted with the device connection key and authenticated owner, platform and account ID. Links store a nonsecret plan, resolved source and sender IDs, account reference, cursor, check time and failure category. An unapproved draft has no account or receiving role. Duplicate destinations (owner, platform, source and trigger) conflict. Removing the last link deletes the stored credential, not the platform grant.

- **GitHub**: use a fine-grained token or an installed GitHub App with its ID and PEM key. Enter a repository name or GitHub URL. Resolve repository ID and logins automatically. With a token, omitted senders mean the token owner only; replies use that account. A successful read does not prove write access. With an App, discover installation and slug, require explicit senders and request a single-repository Issues-write token. No Contents permission is needed. Poll Issue and PR conversation comments about every 30–45 seconds while running, or check now. Resume from a persisted overlapping cursor, not an unlimited history scan. Accept a new human comment starting with the configured `@name`, `@name[bot]` or a single inline-code mention followed by a request. Inline code avoids notifying an unrelated GitHub user. Ignore edits, inline reviews, quotes, bots and unrelated sources. Do not execute a remote head.
- **Feishu**: use a tenant custom app with bot access to the group, group and member lookup, mention events and replies. Resolve the bot, group and allowed members by exact name or ID; reject ambiguity. The official SDK opens an outbound connection per active account for `im.message.receive_v1`. Require the application, consistent tenant, group, allowed human sender and a single leading structured bot mention in a text message. Retry disconnected streams, without claiming offline replay. Keep one receiving device per app; there is no distributed lease.

## Existing self-hosted callbacks

For compatibility only, an existing `REDEVEN_PROJECT_CHANNELS_FILE` selects an absolute owner-private regular JSON file at startup. Keep it outside checkouts and shared data. The file contains `port` (1024–65535) and `connections`. Only this mode opens a listener: `POST /events/{connection-id}` on IPv4 loopback. An HTTPS forwarder must preserve the original body and signature headers. Never expose the Environment management listener or register multiple receivers for the same source.

Each connection has a unique `id`, `platform`, `app_id`, `bot` and nonempty `routes`. Each route lists an exact `project_id`, `source`, optional `alias` and nonempty `senders` (stable string IDs). The same application/tenant or installation cannot have two connections. A source and alias identify one route. The first token after a leading bot mention can be `/alias`; an unknown selector is never a default. Unqualified mentions require an explicit empty-alias route. Connection or policy identity changes require a matching role binding. A saved binding or disconnection increments its revision; stale changes conflict. Old requests are retained separately, not transferred to another recipient. Existing work remains Project-owned.

- `feishu`: tenant key `tenant`, bot open ID `bot`, `app_secret`, `verification_token`, `encrypt_key`, chat ID `source` and user open IDs. The encrypted URL challenge validates the token. Events require the timestamped signature over the original body, tenant/application, verification token and a v2 `im.message.receive_v1` group text from a user with one explicit leading bot mention. No broad chat history access. Replies use a tenant token, original message ID, `reply_in_thread` and stable `uuid`.
- `github`: App slug `bot`, numeric `installation_id`, `webhook_secret`, PEM RSA `private_key`, decimal repository ID `source` and numeric user IDs as strings. Verify the original body HMAC, installation, repository, matching user and sender, and `issue_comment.created`. Accept Issue and PR conversation comments, not inline reviews, bots, edits or deletions. Replies use an App JWT, one-repository installation token limited to Issues write, and the original issue comments endpoint. No Contents permission or execution of a remote head is implied.

## Receipt and recovery

The inbox and fixed receipts do not depend on Flower startup. The managed scheduler checks service readiness before reserving answers or development jobs. While unavailable, leave requests unclaimed and budgets untouched. On the next notification or 15-second sweep in ready or valid degraded state, apply the current grants and limits. Loss of readiness after reservation never authorizes replay.

Both modes use the v9 route revision and inbox. A route and platform message ID identify one record even across new delivery IDs and restarts. Ignore unknown senders, inactive roles, archived projects and pre-binding messages. Managed ingestion checks the original route revision at insertion, so an old poll cannot deliver to a replacement recipient. Changing the binding hides previous requests without moving existing work. Record only the routed text (up to 2,048 UTF-8 bytes), stable sender, source and message address. No automatic association with another conversation. Only the authenticated owner can use the scoped `channels` API. Writes require read/write/execute and Local UI requires a live entry lease.

Show account and target verification separately from actual incoming messages and confirmed replies. A saved account or successful poll alone proves neither. Keep the most recent receipt time for the current route revision, even after dismissal. A confirmed GitHub reply links to the returned comment ID.

Pending requests can be dismissed, answered directly on a managed connection, or bound once to a reviewed delivery. The owner's direct reply uses only the submitted text (up to 2,048 UTF-8 bytes); it creates no work. Reject mentions of the configured GitHub trigger in outgoing answers. Work creation consumes the pending request in the role-binding transaction. Dismissal cannot cancel an admitted item. A linked request accepts only a fixed status and receipt ID after verified Worker work, never logs, transcripts or model output.

An optional seven-day verification receipt grant (schema 15) never runs a model. Background grants pin route revision, role version, expiry, issue time and inbox high-water mark. Only requests created and inserted after authorization qualify. Rebinding, role changes, revocation, expiry or archival disable them. After platform authentication claim the single reply slot as unknown before sending. Persist the external message ID; never replay unknown effects.

For managed GitHub sends, schema 17 stores an outgoing text digest and start time. To reconcile an unknown result, the owner supplies the posted Issue or PR comment link. Read only the configured repository API. Require the original discussion, expected author login and type, unchanged body, matching digest, time within the send window and an unused comment ID. No match means still unknown, not permission to resend. Feishu needs external inspection.

## Unattended development

For managed channels only, a local Environment owner with interactive read/write/execute authority reviews a seven-day grant. Pin account, route revision, allowed senders, role version, registered checkout and commit, model profile, execution policy and CLI version. Never retain the login lease. The CLI uses its current local account, not a verified subscription identity.

After a leading mention, only a new `/develop <task>` enters this path, never automatic Q&A. Schema 18 reserves the request once before model use. Apply the inbox high-water mark and creation time; across a Project allow five reservations per rolling day and two concurrent jobs, subject to tighter execution limits. Each gets up to 30 minutes or grant expiry. Old or unclaimed messages do not inherit a renewed grant.

A dedicated principal opens one [scoped delivery](project-worker-development.md) with no user interaction. Only the role can delegate once, inspect, acknowledge and accept. Recheck authority at model, reservation, process and command boundaries. Revocation requests cancellation; lost observations and interrupted jobs require review, not automatic replay. No original writes or external answers. Only separate receipt authority permits a fixed verification notice.

## Document answers

Preview one project document, its paragraphs, recipient, audience and Environment model. Separate one-shot drafting from a seven-day background grant. Drafts require owner review unless the owner explicitly allows automatic posting to the originating discussion. Neither path authorizes a development task. No browser lease is retained.

Schema 17 pins the document ID and digest plus the model, wire name, provider, endpoint, auth method and account fingerprint. No Desktop or session-only platform fallback. Editing or deleting the document invalidates the grant. Reserve an attempt before inference, one per request, one active and at most five in a rolling 24 hours per Project across all routes. Limit a background operation to 50 seconds through dispatch. An interrupted reservation becomes review-only, not a retry. Revocation requests cancellation; recheck scope after inference and before claiming a reply. Already dispatched effects cannot be recalled.

The Flower adapter receives only the role name, question and approved text (32 passages at most, 2 KiB each, 16 KiB total). A GitHub follow-up may include the last automatically sent passage index from the same grant, sender and discussion. No private transcript, SOUL, repository, tools or Worker. Accept only a single valid paragraph number. Zero, invalid output or failure leaves the request with the owner. Resolve the approved text locally; never send model-generated text automatically.

# Evidence

From the Environment UI package, `pnpm run test:project-channels` starts an isolated test Runtime. Set `REDEVEN_PROJECT_TEST_BROWSER` to WebKit (`webkit`, token) or Chromium (`chromium`, GitHub App). A test-only transport maps platform requests to loopback. Browser checks cover setup, two recipient roles, SDK WebSocket events, polling, review, lost receipts, revocation, budgets and browserless restart. Platform identities and model responses are synthetic.

Store and App Server tests cover migration, scope and delayed startup. `internal/projectchannels` tests include development receipts with simulated Worker evidence. Neither suite certifies a live tenant or a hosted Worker.
