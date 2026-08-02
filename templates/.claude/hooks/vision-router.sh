#!/bin/bash
# UserPromptSubmit hook: detect image input (pasted / local path / URL) and arm the
# TASK-008 write gate by writing pending-<sha>.json markers via extract-image.mjs.
#
# FAILS OPEN, unconditionally: this hook must never block the user's prompt. Any
# failure (malformed stdin, missing extractor, node crash) degrades to "no hint,
# no markers" and exit 0. This is the deliberate opposite of the TASK-008 gate,
# which fails closed on Edit/Write.
#
# Detection only — never decodes an image, never writes an image file. Marker
# writing is delegated entirely to `extract-image.mjs --mark-pending`; this hook
# never computes a sha itself (PLAN §3.1).
#
# Runs on EVERY prompt, 8s budget: one shell-out to extract-image.mjs
# --detect --mark-pending --json, no decoding.

INPUT=$(cat)
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"

INPUT="$INPUT" PROJECT_ROOT="$PROJECT_ROOT" node <<'NODE' || true
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { pathToFileURL } = require('url');

(async () => {
  const payload = (() => {
    try {
      const parsed = JSON.parse(process.env.INPUT || '');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  })();
  const projectRoot = process.env.PROJECT_ROOT;

  function extractPromptText(p) {
    const candidates = [p?.prompt, p?.user_prompt, p?.text];
    for (const candidate of candidates) {
      if (typeof candidate === 'string' && candidate.trim()) return candidate;
    }
    return '';
  }

  const promptText = extractPromptText(payload);

  // URL images are checked first and stripped out so the local-path regex never
  // re-matches the tail of a URL (case c is a hint-only lane — no download here).
  const URL_IMAGE_RE = /https?:\/\/\S+\.(?:png|jpe?g|gif|webp)\b/gi;
  const LOCAL_PATH_RE = /\S+\.(?:png|jpe?g|gif|webp|bmp)\b/gi;

  const urlMatches = promptText.match(URL_IMAGE_RE) || [];
  const textWithoutUrls = promptText.replace(URL_IMAGE_RE, ' ');
  const localMatches = textWithoutUrls.match(LOCAL_PATH_RE) || [];

  // Case (a): shell out to the single owner of image detection + marker writing.
  // Runs on every prompt (cheap: --detect --mark-pending only, never decodes).
  let pastedImageCount = 0;
  const extractorPath = path.join(projectRoot, '.claude', 'ukit', 'index', 'extract-image.mjs');
  if (fs.existsSync(extractorPath)) {
    const args = [extractorPath, '--detect', '--mark-pending', '--json'];
    if (typeof payload?.transcript_path === 'string' && payload.transcript_path.trim()) {
      args.push('--session', payload.transcript_path.trim());
    }
    if (typeof payload?.session_id === 'string' && payload.session_id.trim()) {
      args.push('--session-id', payload.session_id.trim());
    }
    try {
      const out = execFileSync('node', args, {
        cwd: projectRoot,
        encoding: 'utf8',
        timeout: 6000,
      });
      const parsed = JSON.parse(out);
      pastedImageCount = Number(parsed?.imageCount) || 0;
    } catch (err) {
      pastedImageCount = 0;
      process.stderr.write(`vision-router: extractor call skipped (${err?.message ?? err})\n`);
    }
  }

  const cases = [];
  if (pastedImageCount > 0) cases.push('pasted image');
  if (localMatches.length > 0) cases.push('local file path');
  if (urlMatches.length > 0) cases.push('image URL');

  if (cases.length === 0) {
    process.exit(0);
    return;
  }

  // Optional: name the concrete vision model when the UNIC gateway is active
  // (TASK-003). Never fatal — a missing/broken gateway module just omits the note.
  let unicNote = '';
  try {
    const gatewayPath = path.join(projectRoot, '.claude', 'ukit', 'index', 'unic-gateway.mjs');
    if (fs.existsSync(gatewayPath)) {
      const mod = await import(pathToFileURL(gatewayPath).href);
      if (typeof mod.detectUnicGateway === 'function') {
        const result = mod.detectUnicGateway({ rootDir: projectRoot });
        if (result?.unicMode) {
          unicNote = `  (UNIC gateway active — ${result.visionModel} routes through it.)`;
        }
      }
    }
  } catch {
    unicNote = '';
  }

  const lines = [
    `UKIT VISION ROUTE — image input detected (${cases.join(', ')}).`,
    'unic-code / unic-smart cannot read images on this gateway, and Edit/Write is now GATED',
    'until a vision analysis exists. Do this before anything else:',
    '  1. node .claude/ukit/index/extract-image.mjs --json',
    '  2. Agent(subagent_type: "ukit-vision-analyst")  [model: unic-vision]',
    '     Pass the ABSOLUTE paths from images[].path as text — a subagent does NOT',
    '     inherit image blocks; it can only Read files.',
    '  3. Continue the real task using the returned description.',
  ];
  if (urlMatches.length > 0) {
    lines.push('  Image URL detected: WebFetch/save it into .ukit/storage/cache/vision/ first, then delegate.');
  }
  if (unicNote) lines.push(unicNote);

  process.stdout.write(`${lines.join('\n')}\n`);
  process.exit(0);
})().catch((err) => {
  process.stderr.write(`vision-router: unexpected error (${err?.message ?? err})\n`);
  process.exit(0);
});
NODE

exit 0
