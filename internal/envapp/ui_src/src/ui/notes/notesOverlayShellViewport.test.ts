// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';

import { resolveNotesOverlayViewportHosts } from './notesOverlayShellViewport';

describe('notesOverlayShellViewport', () => {
  it('uses the containing main viewport, not a page-owned sidebar', () => {
    const shell = document.createElement('div');
    shell.setAttribute('data-floe-shell', '');

    const sidebar = document.createElement('aside');
    sidebar.setAttribute('data-floe-shell-slot', 'sidebar');
    const contentArea = document.createElement('div');
    contentArea.setAttribute('data-floe-shell-slot', 'content-area');
    const main = document.createElement('main');
    main.setAttribute('data-floe-shell-slot', 'main');
    const anchor = document.createElement('div');

    anchor.appendChild(sidebar);
    main.appendChild(anchor);
    contentArea.appendChild(main);
    shell.append(contentArea);
    document.body.appendChild(shell);

    expect(resolveNotesOverlayViewportHosts(anchor)).toEqual([main]);
  });

  it('falls back to the anchor element when shell slots are unavailable', () => {
    const anchor = document.createElement('div');
    document.body.appendChild(anchor);

    expect(resolveNotesOverlayViewportHosts(anchor)).toEqual([anchor]);
  });

});
