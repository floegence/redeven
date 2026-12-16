---
type: Product Architecture
title: Project repositories, Materials and shared resources
tags: [projects, git, filesystem]
lifecycle: contract
reviewed_at: "2026-12-15"
---
# Summary

A Project references external working directories by repository ID and canonical path. Saving a remote link is not a checkout. Cloning creates a user-owned working tree on the Environment device, then returns an ordinary registered repository. Neither action starts a Worker or grants access to a conversation.

# Contract

## Explicit checkout

`POST /_redeven_proxy/api/projects/{id}/clone` requires a matching `X-Redeven-Project-ID`, the personal owner, current interactive access, Environment read/write/execute and an active Project. Supply `request_id`, `revision`, `name`, `remote_url`, `parent` and a single new `folder` name. For a saved link, also supply its `remote_id`; its Project and address must match. A successful replay of the same request returns the same binding without another clone. A changed payload, stale revision or in-flight destination conflicts.

The parent must exist in readable and writable filesystem scope. Reject destination collisions, Git metadata paths, StateDir overlap and nesting with other registered directories in this Project. Files stages in a private sibling directory. Git uses a bounded noninteractive process, public HTTPS only, no URL credentials, query, fragment, redirects, system/global Git configuration, templates, hooks or recursive submodules. Verify a default commit and the exact local origin. A five-minute deadline or request cancellation stops outstanding Git work. No Project database transaction or topology lock spans the download.

Serialize final publication through the Environment Git coordinator. Recheck the Project revision, archive state, access lease, path scope, parent and staging identities. Register the checkout, remove only the explicitly converted link, and record the receipt in one transaction. Publish with a no-replace rename before commit. Failures before publication roll back and clean owned staging. Filesystem publication and SQLite commit are not one crash-atomic operation: never erase a published checkout after a lost response or uncertain commit. Check the Project inventory and destination first; an intact unregistered checkout can be linked locally.

Normal role selection and [Worker eligibility](project-worker-development.md) apply. A direct terminal launch uses an ordinary non-launcher shell group in this Project at exactly the selected repository path, creating it if needed. No fallback to a different directory or group.

## Materials and shared records

Document editing requires the current Project revision and previous SHA-256. Removing a Material revokes the reference, not the original file or a digest shared with another record. Ordinary interactive roles may request `project_resources` with `view=materials`, list 16 entries per page, then read a document or UTF-8 upload by ID, digest and byte offset. Pages end at a code point boundary within 8 KiB. Check ownership, current membership and digest; reject binary or over-8-MiB role reads. This is not an upload limit. Treat content as untrusted reference data, cite the version and surface conflicts. Revocation cannot retract text already sent.

Schema 10 adds Project-owned remote links and local Materials. Linking a local file or directory checks its type and readable Environment scope. Files owns preview and navigation. Removing a reference leaves the original intact. Materials also supports documents, HTTP(S) links and uploaded files. Nothing attaches implicitly to Flower. Secrets are never Materials.

The upload dialog accepts one selected or dropped file, suggests an editable name and reports acknowledged bytes. Under `/projects/{project}/uploads/{request}`, `PUT /{offset}` appends up to 2 MiB at the next byte offset. The offset travels in the route through the session proxy. Each request requires the matching Project header, personal owner and current read/write access. There is no per-file 8 MiB cap on this path. Legacy inline JSON content remains bounded. Bytes are staged privately on the Environment device, subject to available space. An owner can stage eight transfers at once. DELETE, 15 minutes of inactivity or an orderly store shutdown discards pending data.

POST the name, revision, size and SHA-256 to the transfer URL to publish. Verify the accumulated digest, size, active Project and authorization before publication. A lost confirmation permits retrying the same manifest and request ID against its receipt. The browser fetches large files in byte ranges and verifies size and aggregate SHA-256 before offering a download. The server also verifies the digest for a full read. A partial read alone cannot establish whole-file integrity.

Resource references are many-to-many and queryable from either side. Alongside managed Web Services and Container Services, Projects maintains a personal Environment inventory. A custom entry can carry usage instructions, category, name, provider, region and an HTTPS console link. It has no credentials or verification status. Creation links the record atomically. Edits through a linked Project check both revisions and update the shared record. An installed App can be referenced from multiple Projects without cloning its installation, state or data.

Schema 12 stores optional plain-text instructions in `project_resource_guides` keyed by the shared resource. Clearing the text removes its guide. [Interactive roles](project-management.md#identity-and-permissions) can read instructions only through their own active Project's bindings. The text is reference material and must exclude secrets. Removing one link preserves other Projects' references.

## Verified connections

Schema 11 adds `project_connections` without converting inventory records. `POST /_redeven_proxy/api/projects/{id}/connections` requires the matching Project header, active personal Project, current interactive read/write/execute access and a live Local UI lease where applicable. Restored owner contexts are not accepted. The strict body contains `request_id`, `revision`, and an action. `connect` accepts `name` and a fresh typed `config`; `check` and `disconnect` accept only the bound resource `id` besides the common fields. Never reuse stored credentials against caller-selected targets. No SQL, shell or cloud mutation input is accepted.

Verify outside the write transaction, then check ownership, revision and authorization before committing. Connect creates a shared record, encrypted configuration, Project link and receipt together. A verified connection cannot be modified by the record editor. Multiple accounts use distinct names. Rechecking verifies the original identity and updates the last-success time; this is not a continuous availability signal. Unlink preserves the connection for reuse. Explicit deletion removes the stored connection and local record only when no other Project links it. Neither operation revokes credentials at the provider.

- AWS, Alibaba Cloud and Tencent Cloud sign STS identity requests. Cloudflare verifies an active user API token. Azure checks a client credential against the named subscription. Google uses a service account key and reads the named project. Destinations are fixed HTTPS endpoints without redirects, independent of uploaded configuration. Account verification is not resource discovery or management permission.
- Import concrete SSH aliases in the browser or enter the host, port and user. Support password and explicitly selected private key files, optionally with passphrase. An IdentityFile path is only a filename hint. Do not execute SSH configuration, follow includes or proxy commands, or read files by path. The first handshake stops before user authentication and returns a SHA-256 fingerprint. The user must verify and confirm it. A changed pin fails; no shell is requested.
- Parse database URIs locally into explicit fields. PostgreSQL and MySQL run `SELECT 1`; Redis requires `PING` → `PONG`. Verify TLS against system roots by default. Only an explicit numeric loopback address permits an opt-in plaintext connection. Never silently downgrade.
- SQLite takes only an existing file path on the Environment. Check readable scope and canonical identity, exclude Environment state and Redeven databases, and read the main file's schema in immutable read-only mode. A check excludes uncheckpointed WAL changes and does not attest database integrity or freshness. Recheck the stored canonical path and reject redirection. Never upload, create, modify or remove the database or its sidecars. The connection grants no SQL execution capability.

The Project store encrypts the configuration with AES-256-GCM, a fresh nonce and authenticated owner, resource ID and driver. Its private key file is `projects.sqlite.connections.key` next to the database. A missing or mismatched key with existing data blocks verification and new connections. The key must be protected separately from database exports; this does not protect against a principal with access to both. Connection receipts use a keyed digest for secret-bearing inputs. Only public metadata, target and last successful verification go into the workspace. Do not expose credentials to roles, Workers, logs, URLs, drafts or error responses.

# Evidence

- `TestProjectChunkUploadAndDownload` and `TestProjectUploadPublicationGuards` cover sequencing, access, publication, replay, cancellation and range reads. `ProjectFiles.browser.test.tsx` covers narrow layouts, drops, cancellation and lost confirmations. `pnpm run test:project-workspace` exercises a file over 65 MiB through the authenticated session and checks its contents after download.
- `TestProjectSQLiteAndSharedExtensionsHTTP` checks real files, reserved characters, scope, system state, revalidation, original bytes and extension writes. `TestProjectExtensionsAndGuides` covers schema 11 migration, shared selections, revocation and guide isolation.
- `TestProjectConnectionLifecycle`, `TestProjectConnectionsMigrateV10` and `TestProjectConnectionAPIBoundaries` cover the store, permissions, migration, replays, reopens and shared removal. `TestProjectCloudIdentities` uses protocol fixtures, not live tenant credentials.
- `bash scripts/check_project_connections.sh` requires a built Env App and local PostgreSQL, MySQL and Redis binaries on PATH. The isolated suite starts disposable loopback services and an SSH fixture, exercises login, import, connection, recheck, sharing and deletion through the Runtime, and stops its services on exit.

- `TestProjectCloneCheckout` uses a real HTTPS Git origin for access, conflicts, interrupted transfers, publication, retries and link conversion. `TestProjectSourcesRoundTrip` checks shared records and local references.
- `REDEVEN_PROJECT_TEST_GITHUB=1 pnpm run test:project-workspace` in the Env App package exercises the real directory picker, GitHub checkout, role and brief selection, terminal working directories and group reuse.
- `TestClonedProjectDeliveryWithInstalledCodex` requires `REDEVEN_PROJECT_TEST_GITHUB=1 REDEVEN_WORKER_TEST_AGENTS=codex` on a qualified host. Two live clones receive local test files. Real CLI processes and repository commands run with deterministic loopback model replies, not a subscription.
