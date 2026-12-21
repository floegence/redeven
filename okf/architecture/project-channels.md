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

Personal Environment owners may reuse verified accounts. Resolve source, allowed senders and active recipient per link. Check live session before verification and at commit. Fix origins and timeouts. Deny redirects. Schema 13 encrypts accounts with device connection key, authenticating owner, platform and account ID. Links retain nonsecret plan, resolved source/senders, account reference, cursor, check time and failure category. Drafts lack account and recipient. Enforce unique owner/platform/source/trigger. Last unlink removes local credentials only.

- GitHub resolves repository name/URL and logins. Fine-grained tokens default to owner only. Reads cannot prove writes. Installed Apps take ID and PEM, discover installation and slug, require explicit senders and request single-repository Issues write without Contents. Poll Issue/PR comments every 30–45 seconds or on demand from persisted overlapping cursor. Accept new human requests starting @name, @name[bot] or one inline-code mention to avoid notifications. Ignore edits, inline reviews, quotes, bots and unrelated sources. Never execute remote heads.
- Feishu tenant custom apps need bot group access, group/member lookup, mentions and replies. Require unambiguous exact names or IDs. Use one outbound SDK connection per active account for im.message.receive_v1. Match app, tenant, group, allowed human and one leading structured bot mention in text. Reconnect without guaranteed replay. One device per app, no distributed lease.

## Existing self-hosted callbacks

Compatibility mode alone reads REDEVEN_PROJECT_CHANNELS_FILE (absolute private regular JSON outside shared data and checkouts). Configure port 1024–65535 and connections. Serve IPv4 loopback POST /events/{connection-id}. Forward HTTPS body and signatures intact. Never expose management or duplicate receivers.

Require unique id, platform, app_id, bot and routes per connection. Deduplicate app/tenant and installation. Map each source and optional alias to one project_id and nonempty stable string senders. After leading mention require exact /alias or empty alias for unqualified requests. Bind policy changes explicitly. Save/disconnect increments revision. Reject stale writes.

- Feishu requires tenant, bot open ID, app_secret, verification_token, encrypt_key, chat ID and user open IDs. Validate encrypted challenge token, timestamped signature on original bytes, token, app and tenant. Accept v2 group user text with one leading bot mention. Reply by tenant token, original ID, reply_in_thread and stable uuid without broad history.
- GitHub requires App slug, installation_id, webhook_secret, RSA private_key and decimal repository/user IDs. Verify original HMAC, installation, repository and matching user/sender on issue_comment.created. Exclude bots, edits, deletion and inline reviews. Reply on original issue with App JWT and single-repository Issues write.

## Receipt and recovery

Schema 9 deduplicates route/message ID across retries and restarts. Reject pre-binding, unauthorized, disabled and archived sources. Fence polls by revision. Rebinding hides prior requests without transferring work. Keep routed text (2,048 UTF-8 bytes), sender, source and address. Never infer conversations. Owner writes require read/write/execute and applicable live Local UI lease.

Track verified configuration, last receipt per revision (even dismissed) and confirmed sends separately. Pending requests permit dismissal, managed reply or single consumption at reviewed delivery binding. For instruction routing show recipient description and bind preview to one authorized available development Worker chosen by owner. Direct replies allow owner text only (≤2,048 bytes, no GitHub trigger). No inbox delegation. Dismissal cannot cancel work. Linked items permit only fixed status and receipt ID after verified Worker work.

After platform authentication claim one reply as unknown before sending. Save external IDs and link confirmed GitHub comments. Never replay uncertainty. For uncertain managed sends (schema 17) verify owner-supplied links through configured repository API against discussion, author login/type, unchanged digest, send window and unused ID. Otherwise retain unknown. Inspect Feishu externally.

## Unattended development

Only local Environment owners with interactive read/write/execute may authorize managed channels. For routing instructions preview eligible Workers and require owner choice before confirmation. Pin account, senders, registered checkout and commit, Redi profile, execution policy revision including Worker model, and CLI version. Explain local CLI account and native permissions including possible network and external writes. Require native_permissions=true.

Only a fresh leading mention followed by `/develop <task>` qualifies. Exclude automatic Q&A. Schema 18 reserves once before inference. Cap each Project at five reservations per rolling day and two concurrent jobs subject to tighter execution limits. Stop after 30 minutes or at expiry. Renewal excludes old or unclaimed messages.

A dedicated principal opens one [scoped delivery](project-worker-development.md). Only the role delegates once, inspects, acknowledges and accepts. Recheck at model, reservation and process boundaries, during execution and around independent checks. Cancel on revocation. Review interruptions. Never automatically apply patches or send answers. Fixed notices need separate receipt authority.

## Document answers

Preview document, paragraphs, recipient, audience and Environment model. Separate one-shot drafts from background selection. Require review unless authorized to post in original discussion. Schema 17 pins document ID/digest, model, wire name, provider, endpoint, auth and account fingerprint without Desktop/session fallback. Changes invalidate grants. Reserve before inference once per request (one active, five per rolling day per Project). Allow 50 seconds through dispatch. Review interruptions, cancel on revocation and recheck after inference and before reply claim.

Give Redi only role name, question and approved text (≤32 passages, 2 KiB each, 16 KiB total). GitHub follow-ups may include the last auto-sent index for matching grant, sender and discussion. Exclude transcript, SOUL, repository, tools and Worker. Require one valid paragraph number. Leave zero, invalid output or failures to owner. Resolve approved text locally. Never auto-send generated text.

# Boundaries

Seven-day grants pin route revision, role version, issuance, expiry and inbox high-water mark. Require creation and insertion after authorization. Invalidate on rebind, role change, revocation, expiry or archive. Never retain browser authority or login lease, expose credentials or promise recall.

Inbox and fixed receipts (schema 15) need no model. Reserve answers and development only with ready or validly degraded Redi. Otherwise preserve requests and budgets until notification or 15-second sweep. Readiness loss cannot authorize replay.

# Evidence

In Environment UI run `pnpm run test:project-channels` with `REDEVEN_PROJECT_TEST_BROWSER` set to `webkit` (token) or `chromium` (GitHub App). Isolated Runtime and loopback fixtures cover setup, two recipients, SDK WebSocket events, polling, review, lost receipts, revocation, budgets and browserless restart with synthetic identities and models.

Store/App Server tests cover migration, scope and delayed startup. `internal/projectchannels` simulates Worker evidence for receipts. Neither qualifies live tenants or hosted Workers.
