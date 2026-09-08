#!/bin/bash
# UserPromptSubmit hook: detect image input (pasted / local path / URL) and mark it for
# the vision analyst by writing pending-<sha>.json markers via extract-image.mjs.
#
# FAILS OPEN, unconditionally: this hook must never block the user's prompt. Any
# failure (malformed stdin, missing extractor, node crash) degrades to "no hint,
# no markers" and exit 0. Advisory only — nothing is ever blocked.
#
# Detection only — never decodes an image, never writes an image file. Marker
# writing is delegated entirely to `extract-image.mjs --mark-pending`; this hook
# never computes a sha itself (PLAN §3.1).
#
# Runs on EVERY prompt, 8s budget: one shell-out to extract-image.mjs
# --detect --mark-pending --json, no decoding.
#
# Hint policy (dedup): the full dispatch hint fires ONLY when the extractor armed
# NEW pending markers this prompt. Mentions whose markers already carry
# analyzed-<sha>.json receipts are silent — re-hinting a closed, analyzed image on
# every unrelated prompt is the false-positive loop this version exists to kill.
# A named path that does not resolve from the project root gets a short note only.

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

  // Tri-state: true | false | null(unknown). Only a positive false short-circuits.
  async function detectUnicModeSafe() {
    try {
      const gatewayPath = path.join(projectRoot, '.claude', 'ukit', 'index', 'unic-gateway.mjs');
      if (!fs.existsSync(gatewayPath)) return null;
      const mod = await import(pathToFileURL(gatewayPath).href);
      if (typeof mod.detectUnicGateway !== 'function') return null;
      return !!mod.detectUnicGateway({ rootDir: projectRoot })?.unicMode;
    } catch {
      return null;
    }
  }

  const unicMode = await detectUnicModeSafe();

  // Off the UNIC gateway Claude reads images natively, so there is nothing to route and
  // nothing to gate. Exit before marking anything: an armed marker that the gate will
  // stand down on anyway is pure noise, and the advice text used to demand an analyst run
  // whose receipt could never be accepted. Only a POSITIVE false short-circuits; null
  // (detection failed) still routes, matching the gate's fail-safe direction.
  //
  // Cheaper than the old order, too: this replaces an execFileSync node spawn per prompt
  // with one local import on the overwhelmingly common off-gateway path.
  if (unicMode === false) {
    process.exit(0);
  }

  // URL images are checked first and stripped out so the local-path regex never
  // re-matches the tail of a URL (case c is a hint-only lane — no download here).
  const URL_IMAGE_RE = /https?:\/\/\S+\.(?:png|jpe?g|gif|webp)\b/gi;
  const LOCAL_PATH_RE = /\S+\.(?:png|jpe?g|gif|webp|bmp)\b/gi;

  const urlMatches = promptText.match(URL_IMAGE_RE) || [];
  const textWithoutUrls = promptText.replace(URL_IMAGE_RE, ' ');
  const localMatches = textWithoutUrls.match(LOCAL_PATH_RE) || [];

  // Shell out to the single owner of image detection + marker writing. Runs on every
  // prompt (cheap: --detect --mark-pending, never decodes). All three input forms are
  // armed here, not just pasted images. --ref hashes a local file's bytes / a URL
  // string inside the extractor.
  let extractorJson = null;
  const extractorPath = path.join(projectRoot, '.claude', 'ukit', 'index', 'extract-image.mjs');
  if (fs.existsSync(extractorPath)) {
    const args = [extractorPath, '--detect', '--mark-pending', '--json'];
    if (typeof payload?.transcript_path === 'string' && payload.transcript_path.trim()) {
      args.push('--session', payload.transcript_path.trim());
    }
    if (typeof payload?.session_id === 'string' && payload.session_id.trim()) {
      args.push('--session-id', payload.session_id.trim());
    }
    for (const ref of [...localMatches, ...urlMatches]) {
      args.push('--ref', ref);
    }
    try {
      const out = execFileSync('node', args, {
        cwd: projectRoot,
        encoding: 'utf8',
        timeout: 6000,
      });
      extractorJson = JSON.parse(out);
    } catch (err) {
      process.stderr.write(`vision-router: extractor call skipped (${err?.message ?? err})\n`);
    }
  }

  // Decide from what the EXTRACTOR did, not from prompt-text regex hits: `written`
  // markers are genuinely new work; `alreadyAnalyzed` entries are closed cases that
  // must stay silent. Regex mentions alone no longer trigger the full hint.
  const images = Array.isArray(extractorJson?.images) ? extractorJson.images : [];
  const analyzed = Array.isArray(extractorJson?.alreadyAnalyzed) ? extractorJson.alreadyAnalyzed : [];
  const sessionId = typeof extractorJson?.sessionId === 'string' && extractorJson.sessionId
    ? extractorJson.sessionId
    : '';
  const armedCount = images.length;
  const armedRefs = new Set(images.filter((img) => typeof img?.ref === 'string').map((img) => img.ref));
  const analyzedRefs = new Set(analyzed.filter((a) => typeof a?.ref === 'string').map((a) => a.ref));
  const unresolvedLocal = localMatches.filter(
    (m) => !armedRefs.has(m.trim()) && !analyzedRefs.has(m.trim())
  );
  const cases = [];
  if (images.some((img) => !img?.source)) cases.push('pasted image');
  if (images.some((img) => img?.source === 'path')) cases.push('local file path');
  if (images.some((img) => img?.source === 'url')) cases.push('image URL');

  if (armedCount === 0) {
    // No NEW markers. Only speak up when a named path never resolved at all —
    // an already-analyzed mention is a closed case and stays silent.
    if (unresolvedLocal.length > 0) {
      const lines = [
        `UKIT VISION ROUTE — named image path did not resolve from the project root (${unresolvedLocal[0]}).`,
        'Nothing was armed for analysis. Resolve the real path or drop the reference;',
        'never guess at the contents of an image you cannot read.',
      ];
      process.stdout.write(`${lines.join('\n')}\n`);
    }
    process.exit(0);
    return;
  }

  // Only unicMode true or null reach here; off-gateway already exited. There is no
  // fallback-model branch to advertise. There must never be one: the analyst
  // self-reports the model it really ran on, so telling it to claim some other ID is
  // asking it to falsify the receipt.
  let unicNote = '';
  if (unicMode === true) {
    try {
      const gatewayPath = path.join(projectRoot, '.claude', 'ukit', 'index', 'unic-gateway.mjs');
      const mod = await import(pathToFileURL(gatewayPath).href);
      const result = mod.detectUnicGateway({ rootDir: projectRoot });
      if (result?.visionModel) {
        unicNote = `  (UNIC gateway active — ${result.visionModel} routes through it.)`;
      }
    } catch {
      unicNote = '';
    }
  }

  // Capability-framed, never provider identity: the remedy is "don't guess — use a
  // verified reader", which holds whether the active model reads images natively or
  // must hand off to the specialist.
  const reasonLines = [
    'Advisory: never guess at image contents. If the active model has VERIFIED native',
    'vision for these images it may read them directly; otherwise dispatch the specialist',
    'before relying on them:',
  ];

  const lines = [
    `UKIT VISION ROUTE — new image input detected (${cases.join(', ')}).`,
    ...reasonLines,
    '  1. node .claude/ukit/index/extract-image.mjs --json',
    '  2. Agent(subagent_type: "ukit-vision-analyst")  [model: unic-vision]',
    '     Send the ABSOLUTE paths from images[].path as TEXT (subagents do NOT inherit',
    '     image blocks; they can only Read files). Include the task envelope: the ORIGINAL',
    '     user prompt verbatim, the visual question, and the task goal — the analyst must',
    '     know what the images are FOR.',
    '  3. Continue the real task using the analyst\'s OBSERVATIONS + INFERENCES.',
  ];
  if (sessionId) {
    lines.push(`  Markers armed under sessionId: ${sessionId} (receipts: analyzed-<sha>.json).`);
  }
  if (images.some((img) => img?.source === 'url')) {
    lines.push('  Image URL detected: ukit-vision-analyst downloads it with Bash into');
    lines.push('  .ukit/storage/cache/vision/, then Reads the downloaded file.');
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
