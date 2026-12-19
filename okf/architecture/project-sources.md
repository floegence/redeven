---
type: Product Architecture
title: Project repositories, Materials and shared resources
tags: [projects, git, filesystem]
lifecycle: contract
reviewed_at: "2026-12-18"
---
# Summary

A Project references external working directories by repository ID and canonical path. Saving a remote link is not a checkout. Cloning creates a user-owned working tree on the Environment device, then returns an ordinary registered repository. Neither action starts a Worker or grants access to a conversation.

# Contract

## Explicit checkout

POST /_redeven_proxy/api/projects/{id}/clone with matching X-Redeven-Project-ID requires an active Project, personal owner and live interactive read/write/execute. Supply request_id, revision, name, remote_url, parent and a single new folder name. A remote_id must match Project and address. Exact replay returns the binding; changed input, stale revision and in-flight destination conflict.

Require an existing readable, writable parent in scope. Reject collisions, Git metadata paths, StateDir overlap and nesting with other Project checkouts. Stage privately in a sibling. Run bounded noninteractive Git over public HTTPS without URL credentials, query, fragment, redirects, global/system config, templates, hooks or recursive submodules. Verify default commit and exact origin. Stop on cancellation or five minutes. Never hold a Project transaction or topology lock through transfer.

Serialize publication through the Environment Git coordinator. Recheck revision, archive, lease, scope and parent/staging identities. In one transaction register checkout, remove only the converted link and record receipt; rename without replacement before committing. Roll back and clean owned staging on pre-publication failure. After uncertainty inspect inventory and destination; link an intact unregistered checkout locally.

Use ordinary [Worker eligibility](project-worker-development.md). Terminal opens at that exact path in an ordinary non-launcher Project shell group, creating it if needed. No fallback.

## Materials and shared records

Schema 10 stores remote links and local references. Check type and readable scope. Files owns preview and navigation. Also support documents, HTTP(S) links and uploads. Require current Project revision and previous SHA-256 for document edits. Removal revokes only the reference, not original files or shared digests. No implicit attachments or secrets.

Interactive roles use `project_resources` with `view=materials` to list document and upload metadata, 16 per page. Only the [Redi Worker](project-worker-routing.md) receives explicitly selected UTF-8 text: at most eight IDs with exact SHA-256, 96 KiB total. Verify owner, active membership, size, bytes and digest; fail without a partial answer on missing, stale, binary or oversized input. This is not an upload limit. Treat sources as untrusted. Revocation cannot retract text already sent.

Accept one selected or dropped file with editable name and acknowledged progress. Under /projects/{project}/uploads/{request}, PUT /{offset} appends up to 2 MiB at the next byte offset. Preserve offset in the route through session proxy. Check Project header, personal owner and read/write permission per request. Only legacy inline JSON has the 8 MiB cap. Stage privately on device subject to space, eight transfers per owner. Discard pending data on DELETE, 15 minutes idle or orderly shutdown.

POST name, revision, size and SHA-256 to publish. Verify digest, size, active Project and access. Retry lost confirmation against the same manifest and request ID. Verify aggregate digest and size after range downloads and on server full reads, never infer integrity from a partial read.

The personal Environment inventory complements Web and Container Services. Query links from either side. Create and link atomically. Shared edits check both revisions. Custom entries can carry category, name, provider, region and HTTPS console URL but no credentials or verification. Schema 12 stores optional instructions in project_resource_guides by resource. Clearing removes the guide. Pass these untrusted, secret-free notes only to a Redi Worker with explicitly selected linked resources (up to eight IDs). Removing a link preserves other links. Installed Apps share installation, state and data.

## Verified connections

Schema 11 adds project_connections without converting inventory. POST /_redeven_proxy/api/projects/{id}/connections requires matching Project header, active personal Project and interactive read/write/execute with current Local UI lease where applicable. Reject restored contexts. Require request_id, revision and action. Connect accepts name and fresh typed config. Check and disconnect take only the bound ID. Never send saved credentials to caller-selected targets.

Verify outside the transaction, then recheck owner, revision and authority. Save record, encrypted config, link and receipt together. Use distinct names for multiple accounts. No record-editor changes to verified connections. Recheck original identity and update last-success time. Unlink retains credentials; explicit deletion requires no other Project link and deletes only local data.

- AWS, Alibaba Cloud and Tencent Cloud sign STS identity requests. Cloudflare verifies an active user API token. Azure checks a client credential against the named subscription. Google uses a service account key and reads the named project. Destinations are fixed HTTPS endpoints without redirects, independent of uploaded configuration. Account verification is not resource discovery or management permission.
- Import concrete SSH aliases in the browser or enter the host, port and user. Support password and explicitly selected private key files, optionally with passphrase. An IdentityFile path is only a filename hint. Do not execute SSH configuration, follow includes or proxy commands, or read files by path. The first handshake stops before user authentication and returns a SHA-256 fingerprint. The user must verify and confirm it. A changed pin fails; no shell is requested.
- Parse database URIs locally into explicit fields. PostgreSQL and MySQL run `SELECT 1`; Redis requires `PING` → `PONG`. Verify TLS against system roots by default. Only an explicit numeric loopback address permits an opt-in plaintext connection. Never silently downgrade.
- SQLite takes only an existing file path on the Environment. Check readable scope and canonical identity, exclude Environment state and Redeven databases, and read the main file's schema in immutable read-only mode. A check excludes uncheckpointed WAL changes and does not attest database integrity or freshness. Recheck the stored canonical path and reject redirection. Never upload, create, modify or remove the database or its sidecars. The connection grants no SQL execution capability.

# Boundaries

Renaming and SQLite commit are not jointly atomic. Never erase published checkouts after uncertainty. Verification is not continuous monitoring, provider revocation, arbitrary SQL, shell access or cloud mutation.

The Project store encrypts the configuration with AES-256-GCM, a fresh nonce and authenticated owner, resource ID and driver. Its private key file is `projects.sqlite.connections.key` next to the database. A missing or mismatched key with existing data blocks verification and new connections. The key must be protected separately from database exports; this does not protect against a principal with access to both. Connection receipts use a keyed digest for secret-bearing inputs. Only public metadata, target and last successful verification go into the workspace. Do not expose credentials to roles, Workers, logs, URLs, drafts or error responses.

# Evidence

- TestProjectChunkUploadAndDownload and TestProjectUploadPublicationGuards: sequencing, replay, cancellation, ranges and publication.
- TestProjectSQLiteAndSharedExtensionsHTTP, TestProjectConnectionLifecycle, TestProjectConnectionsMigrateV10 and TestProjectConnectionAPIBoundaries: scope, identity, integrity and migration.
- scripts/check_project_connections.sh: built Env App, private PostgreSQL, MySQL, Redis and SSH fixtures; requires local server tools and PTY allocation.
- TestProjectCloneCheckout: HTTPS origin, collision, interruption, retries and link conversion. REDEVEN_PROJECT_TEST_GITHUB=1 enables public checkout and terminal checks in the Env App test:project-workspace suite. TestClonedProjectDeliveryWithInstalledCodex also requires REDEVEN_WORKER_TEST_AGENTS=codex on a qualified host.
