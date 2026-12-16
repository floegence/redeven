import type { MarkdownMediaLabels } from '@floegence/floe-webapp-core/chat';

export type FlowerMarkdownMediaCopy = MarkdownMediaLabels & {
  generating: string;
  incomplete: string;
  showSource: string;
  showPreview: string;
  more: string;
  copyHTML: string;
  copied: string;
  copyFailed: string;
  replay: string;
  previewImage: string;
  previewHTML: string;
  previewHTMLWindow: string;
  linkUnavailable: string;
  anchorUnavailable: string;
  pointerLocked: string;
  relativePathUnavailable: string;
  invalidLink: string;
  unsupportedLink: string;
  revealInFolder: string;
  htmlTooLarge: string;
  svgTooLarge: string;
  svgUnsupported: string;
  fileDenied: string;
  fileMissing: string;
  unsupportedFile: string;
};

export const markdownMediaEnUS = {
  "generating": "Creating preview\u2026",
  "incomplete": "Generation interrupted. Source is available.",
  "showSource": "Show HTML source",
  "showPreview": "Show preview",
  "more": "More actions",
  "copyHTML": "Copy HTML",
  "copied": "Copied",
  "copyFailed": "Select and copy the source.",
  "replay": "Reload preview",

  "image": "Image",
  "previewImage": "Preview image",
  "previewHTML": "Open file preview",
  "previewHTMLWindow": "Open preview window",
  "linkUnavailable": "This link could not be opened in this preview.",
  "pointerLocked": "Mouse locked; press Esc to exit",
  "anchorUnavailable": "The linked section was not found.",
  "relativePathUnavailable": "Cannot resolve this relative link because the preview has no source directory.",
  "invalidLink": "This link is invalid.",
  "unsupportedLink": "This link protocol is not supported.",
  "revealInFolder": "Open containing folder",
  "htmlTooLarge": "HTML files over 20 MiB can’t be previewed here.",
  "svgTooLarge": "SVG files over 512 KiB can’t be previewed here.",
  "svgUnsupported": "This SVG contains unsupported content.",
  "fileDenied": "You don’t have permission to preview this file.",
  "fileMissing": "File not found.",
  "unsupportedFile": "This file type can’t be previewed here.",
  "video": "Video",
  "audio": "Audio",
  "html": "Interactive preview",
  "loading": "Loading preview…",
  "unavailable": "Preview unavailable",
  "retry": "Retry",
  "expand": "Expand preview",
  "collapse": "Collapse preview",
  "open": "Open source",
  "close": "Close preview"
} satisfies FlowerMarkdownMediaCopy;
