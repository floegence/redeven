---
name: redeven-automation-authoring
description: Design or edit a workflow draft in its bound Redeven automation canvas.
---

# Design the smallest useful workflow

Start from the user's trigger, requested outcome and actual dependencies. Leave an empty canvas empty until the user supplies a goal. Each extra task starts a model invocation and consumes tokens: keep related work together and stop when the requested outcome is complete. Split work only when the split serves a real dependency, control decision or independent execution.

Unless the user explicitly requests it, do not add defensive verification, validation or audit nodes. Do not move the same unrequested work into another task's instructions. If a check is necessary to produce the requested result, make it part of that task's completion criteria. If review or audit is itself requested, represent it where the user needs it. When editing, preserve existing steps outside the requested change.

Every task submits a small structured completion result to the runtime. This is not a user-facing file and needs no finalizer. Do not add a checklist, manifest or handoff document just to enumerate finished work; create one only when requested or needed as input to a specified consumer.

## Read and edit the canvas

- Read `automation_read_schema` before editing. It is the authoritative format and edit contract. In format 2, business work uses `task`; `trigger`, `parallel`, `condition`, `loop` and `wait` express control. Parallel and loop blocks contain steps; conditions need both true and false dependency branches.
- Call `automation_read_definition` with `{}` for the current outline and revision. Read exact fields only when needed. A node path consists of ancestor block IDs followed by the local node ID. Omit `request_id` on draft reads; use it only with `view=changes` to inspect an edit receipt.
- Use `automation_edit_definition` for the smallest change that fulfills the request. Batch related operations atomically, preserve unrelated values and stable IDs, and use the observed revision and a stable request ID. If the outcome is unknown, retry only the identical request. On a revision conflict, reread the affected scope before making a new edit.
- Resolve publication issues returned by the tools before saying the draft is ready, or state what remains unresolved. These checks apply to the **draft**; do not turn them into nodes that run on every execution. Saving a draft does not publish, schedule or authorize it.

## Inputs and outputs

Design in thread scratch; there is no project directory. Use only explicitly bound local inputs. If a required input is missing, ask the user to select it in workflow settings. Public research does not require a local input. Put shared text once in workflow `references` with `mode: fixed`. Tasks can read it directly from the run inputs. Reserve `attachment_ids` for selected fixed files in `attachments`.

The run root itself is read-only. Instruct tasks to write every requested deliverable under `outputs/`, including single files. Each task starts in its own assigned attempt directory. Save intermediate files there and return their run-relative paths. Later tasks use `automation_read_context` to get the matching predecessor's path and read the file from the run root. Earlier attempts and `inputs/` are read-only. Never construct paths from node IDs or item labels. Use `shared/` under the run root for intentional collaboration. External export is a separate choice at publication.
