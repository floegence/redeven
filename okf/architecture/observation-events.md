---
type: Architecture Contract
title: Observation and target action events
tags: [architecture, observation, flower, computer-use]
lifecycle: contract
reviewed_at: "2026-10-22"
---
# Summary

Publish running, result and error as ordinary Flower tool observations with tool and target IDs, location, approval, summary and attachment descriptor. Render from the existing workspace stream and resolve screenshots via canonical attachment preview.

# Contract

Never add lifecycle SSE, poll state or infer target from a window.

# Boundaries

Runtime owns execution and provenance. Flower renders and controls. Only workspace events persist. Ephemeral target frames grant no authority and stay outside timeline and replay.

# Evidence

- `redeven:internal/ai/run.go` - Source.
