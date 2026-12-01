import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const RT = path.resolve('template_project/.claude/ukit/runtime');
const load = (f) => import(pathToFileURL(path.join(RT, f)).href);

let tmp;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r6-')); });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

describe('safe-patch-core ".."-prefixed names inside the root', () => {
  it('isOsTempPath: file under a dir named "..cache" inside temp root is a temp path', async () => {
    const sp = await load('safe-patch-core.mjs');
    const target = path.join(os.tmpdir(), '..cache', 'x.txt');
    expect(sp.isOsTempPath(target, '/nonexistent-project-root')).toBe(true);
  });
  it('resolveEditTarget keeps the strict C97 contract for a relative ".."-prefixed name', async () => {
    // C97 (tests/index/c97ExternalSpecPaths.test.js f1-a/f1-c) pins that the
    // strict resolver refuses `..name` so callers emit a structured block.
    const sp = await load('safe-patch-core.mjs');
    expect(() => sp.resolveEditTarget(tmp, '..cache/x')).toThrow(/escapes project root/);
  });
});

describe('block-breaker / loop-state quote normalisation', () => {
  it('normalizeBlockReason keeps apostrophes inside words from swallowing text', async () => {
    const { normalizeBlockReason } = await load('block-breaker.mjs');
    const a = normalizeBlockReason("can't edit a.js because it's locked");
    const b = normalizeBlockReason("can't delete b.js because it's locked");
    expect(a).not.toBe(b);
  });
  it('reasonCodeFor distinguishes different reasons that contain contractions', async () => {
    const { reasonCodeFor } = await load('loop-state.mjs');
    expect(reasonCodeFor('o', "can't edit a.js because it's locked"))
      .not.toBe(reasonCodeFor('o', "can't delete b.js because it's locked"));
  });
  it('real quoted strings are still collapsed', async () => {
    const { normalizeBlockReason } = await load('block-breaker.mjs');
    expect(normalizeBlockReason("blocked 'a' now")).toBe(normalizeBlockReason("blocked 'b' now"));
  });
});

describe('reinject-context capSummaryInstructions', () => {
  it('never leaves a lone high surrogate at the cut', async () => {
    const { capSummaryInstructions } = await load('reinject-context.mjs');
    const out = capSummaryInstructions(`${'a'.repeat(9)}\u{1F600}tail`, 11);
    expect(out.length).toBeLessThanOrEqual(11);
    expect(/[\ud800-\udbff](?![\udc00-\udfff])/.test(out)).toBe(false);
    expect(out.endsWith('…')).toBe(true);
  });
});

describe('shell-watch redact', () => {
  it('redacts space-separated CLI flag secrets', async () => {
    const { redact } = await load('shell-watch.mjs');
    const out = redact('deploy --token abc123 --password hunter2 --region eu');
    expect(out).not.toContain('abc123');
    expect(out).not.toContain('hunter2');
    expect(out).toContain('--region eu');
  });
});

describe('handoff-intent isRunAllRequest negated-stop phrasing', () => {
  it.each([
    "don't stop, run all tasks",
    'without stopping, finish all tasks',
    'do not stop until all tasks are done',
  ])('%s is a run-all request', async (text) => {
    const { isRunAllRequest } = await load('handoff-intent.mjs');
    expect(isRunAllRequest(text)).toBe(true);
  });
  it("still vetoes genuine negation", async () => {
    const { isRunAllRequest } = await load('handoff-intent.mjs');
    expect(isRunAllRequest("don't run all tasks")).toBe(false);
  });
});
