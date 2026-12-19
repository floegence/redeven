---
type: Product Architecture
title: Project message channels
tags: [projects, flower, permissions, channels]
lifecycle: contract
reviewed_at: "2026-12-18"
---
# Summary

Connect GitHub or Feishu from the Project conversation header, without a public endpoint or startup file. A [manager](project-management.md) can prepare settings, not authorize an account. Inbox access grants no execution. Document answers, development and receipts require separate consent.

# Contract

## In-product setup

A personal Environment owner can reuse a verified account. Choose a source, allowed people and active recipient per link. Resolve names to IDs; validate the live session before verification and at commit. Use fixed origins, timeouts and no redirects. Schema 13 encrypts accounts with the device connection key, authenticating owner, platform and account ID. Links store the nonsecret plan, resolved source and senders, account reference, cursor, check time and failure category. Drafts have no account or receiving role. Enforce unique owner/platform/source/trigger. Last unlink deletes stored credentials, not the platform grant.

- GitHub: resolve repository name or URL and logins. Fine-grained tokens default to their owner only; reads do not prove write access. For an installed App, accept ID and PEM, discover installation and slug, require explicit senders and request one-repository Issues write, not Contents. Poll Issue/PR comments every 30–45 seconds or on demand from a persisted overlapping cursor. Accept new human requests beginning with @name, @name[bot] or one inline-code mention (avoids notifying unrelated users). Ignore edits, inline reviews, quotes, bots and unrelated sources. Never execute a remote head.
- Feishu: a tenant custom app needs bot group access, group/member lookup, mentions and replies. Resolve exact names or IDs; reject ambiguity. Open one outbound SDK connection per active account for im.message.receive_v1. Require matching app, tenant, group, allowed human and one leading structured bot mention in text. Reconnect without promising offline replay. Use one device per app; no distributed lease.

## Existing self-hosted callbacks

Only compatibility mode uses REDEVEN_PROJECT_CHANNELS_FILE: absolute private regular JSON outside shared data and checkouts, port 1024–65535 and connections. Listen on IPv4 loopback POST /events/{connection-id}. HTTPS forwarding preserves body and signatures. Never expose management or duplicate receivers.

Each connection has unique id, platform, app_id, bot and routes. Do not duplicate an app/tenant or installation. Map each source and optional alias to one project_id and nonempty stable string senders. After a leading mention, /alias selects a route. Unknown aliases never fall back; unqualified mentions require an empty-alias route. Policy changes require a matching binding. Save/disconnect advances revision; stale writes conflict.

- Feishu: tenant, bot open ID, app_secret, verification_token, encrypt_key, chat ID and user open IDs. Validate encrypted challenge token. Check timestamped signature on original bytes, token, app and tenant. Require v2 group text with one leading bot mention by a user. Reply by tenant token, original ID, reply_in_thread and stable uuid. No broad history.
- GitHub: App slug, installation_id, webhook_secret, RSA private_key, decimal repository and user IDs. Verify original HMAC, installation, repository and matching user/sender on issue_comment.created. Exclude bots, edits, deletions and inline reviews. Use App JWT and single-repository Issues write for original issue comments.

## Receipt and recovery

Deduplicate by route and platform message ID across retries and restarts (schema 9). Reject pre-binding, unauthorized, disabled or archived sources. Fence polls by revision. Rebinding hides previous requests without transferring work. Keep routed text (2,048 UTF-8 bytes), sender, source and address. Never infer a conversation. Scoped owner writes require read/write/execute and a live Local UI lease where applicable.

Distinguish verified configuration, last receipt per revision (even after dismissal) and confirmed sends. Pending requests allow dismissal, direct managed replies or consumption once on binding a reviewed delivery. For a reviewed delivery with instruction routing, show the recipient's description. No role is making a delegation in the inbox. Require the owner to choose one authorized, available development Worker and bind the preview to it. Direct replies contain only owner text up to 2,048 bytes and no GitHub trigger. No implicit work. Dismissal never cancels work. Linked items allow only fixed status and receipt ID after verified Worker work.

Claim one reply as unknown after platform authentication and before sending. Persist external IDs; never replay uncertainty. Link confirmed GitHub comments. For uncertain managed sends (schema 17), check owner-supplied links via the configured repository API against discussion, author login/type, unchanged text digest, send window and unused ID. Otherwise remain unknown. Inspect Feishu externally.

## Unattended development

For managed channels only, a local Environment owner with interactive read/write/execute authority reviews a seven-day grant. For instruction-based routing there is no concrete task yet. Return eligible Worker choices in the preview and require the owner to choose one before grant confirmation. Pin account, route revision, allowed senders, role version, registered checkout and commit, Redi model profile, execution policy revision with its Worker model choice, and CLI version. Never retain the login lease. Explain the local CLI account and native permissions, including possible network access and writes outside the copy. Require native_permissions=true to enable the grant.

After a leading mention, only a new `/develop <task>` enters this path, never automatic Q&A. Schema 18 reserves the request once before model use. Apply the inbox high-water mark and creation time; across a Project allow five reservations per rolling day and two concurrent jobs, subject to tighter execution limits. Each gets up to 30 minutes or grant expiry. Old or unclaimed messages do not inherit a renewed grant.

A dedicated principal opens one [scoped delivery](project-worker-development.md). Only the role delegates once, inspects, acknowledges and accepts. Recheck at model, reservation and process boundaries, during execution and before and after independent checks. Cancel on revocation; interruptions require review. Redeven does not automatically apply patches to the original or send answers. Fixed notices require separate receipt authority.

## Document answers

Preview document, paragraphs, recipient, audience and Environment model. Separate one-shot drafts from background selection. Require review unless authorized to post to the original discussion. Schema 17 pins document ID/digest, model, wire name, provider, endpoint, auth and account fingerprint. No Desktop/session fallback. Document changes invalidate grants. Reserve before inference: once per request, one active and five per rolling day across a Project. Allow 50 seconds through background dispatch. Interrupted attempts require review. Cancel on revocation; recheck after inference and before reply claim.

The Redi adapter receives only the role name, question and approved text (32 passages at most, 2 KiB each, 16 KiB total). A GitHub follow-up may include the last automatically sent passage index from the same grant, sender and discussion. No private transcript, SOUL, repository, tools or Worker. Accept only a single valid paragraph number. Zero, invalid output or failure leaves the request with the owner. Resolve the approved text locally; never send model-generated text automatically.

# Boundaries

Seven-day grants pin route revision, role version, issue time, expiry and inbox high-water mark. Creation and insertion must follow authorization. Rebinding, role changes, revocation, expiry or archival invalidate grants. Never retain browser authority, expose stored credentials or promise recall after dispatch.

Inbox and fixed receipts (schema 15) need no model. Reserve answers and development only when Redi is ready or validly degraded. Until then keep requests and budgets untouched; reassess on notification or 15-second sweep. Losing readiness never grants replay.

# Evidence

From the Environment UI package, `pnpm run test:project-channels` starts an isolated test Runtime. Set `REDEVEN_PROJECT_TEST_BROWSER` to WebKit (`webkit`, token) or Chromium (`chromium`, GitHub App). A test-only transport maps platform requests to loopback. Browser checks cover setup, two recipient roles, SDK WebSocket events, polling, review, lost receipts, revocation, budgets and browserless restart. Platform identities and model responses are synthetic.

Store and App Server tests cover migration, scope and delayed startup. `internal/projectchannels` tests include development receipts with simulated Worker evidence. Neither suite certifies a live tenant or a hosted Worker.
