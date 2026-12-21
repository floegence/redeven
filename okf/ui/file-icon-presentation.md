---
type: UI Contract
title: File icon presentation
tags: [ui, files, git, flower, upstream]
lifecycle: contract
reviewed_at: "2026-11-01"
---
# Summary

Floe owns filename recognition, SVG artwork and palettes. Redeven supplies names, directory/link metadata and size. Preserve reviewed format distinctions and the generic fallback. Preview, execution and extraction each require separate format and permission checks.

# Contract

Files lists, grids, trees, pickers, Git labels, Redi and Ask Redi share `FileItemIcon`.

Outlined SVG labels are font-independent.

Preserve reference resolution, attachment admission, preview, removal and focus.

# Boundaries

Upstream design studies remain regression fixtures only. Release new formats or artwork corrections upstream before upgrading Redeven.

# Evidence

- `redeven:internal/envapp/ui_src/package.json`
