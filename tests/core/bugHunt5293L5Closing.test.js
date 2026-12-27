// Closing cases of bug hunt lane 5: half an emoji after a cut, stored decomposed (NFD) Vietnamese,
// CRLF topic pages, and failures of commands run after `cd`.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import { renderMarkdownDoc } from '../../template_project/.claude/ukit/runtime/memory-recall.mjs';
import { renderEditHint } from '../../template_project/.claude/ukit/runtime/memory-lanes.mjs';
import { scrubTopicNotes } from '../../template_project/.claude/ukit/runtime/memory-topics.mjs';
import { buildMemoryHit, buildMarkdownHit } from '../../src/core/memory/memoryHit.js';
import { buildEpisode } from '../../src/core/memory/episodes.js';
import { search } from '../../src/core/memory/retrieval.js';
import { detectConflict, runHygiene } from '../../src/core/memory/hygiene.js';
import { proposePatternCandidate } from '../../src/core/memory/store.js';
import { classifyWrite } from '../../src/core/memory/writeClassification.js';
import { mineFailurePatterns } from '../../src/diagnostics/failurePatterns.js';
import { classifyPattern } from '../../src/learning/lessonClass.js';

const REINJECT_HOOK = path.resolve(process.cwd(), 'template_project/.claude/hooks/reinject-context.sh');

let tmp;
let home;
beforeEach(async () => {
  tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-l5c-')));
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-l5ch-'));
});
afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
  await fs.rm(home, { recursive: true, force: true });
});

async function put(rel, data) {
  const file = path.join(tmp, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, typeof data === 'string' ? data : JSON.stringify(data));
  return file;
}

describe('shortened text never ends in half an emoji', () => {
  const emoji = '\u{1F600}'.repeat(600);
  // Both parities: a cut lands inside a pair for one of the two prefixes.
  const bothOffsets = (cut) => ['', 'a'].map((prefix) => cut(prefix + emoji));

  it('markdown memory line', () => {
    for (const out of bothOffsets((text) => renderMarkdownDoc({ text }, 120))) expect(out.isWellFormed()).toBe(true);
  });

  it('edit hint memory line and total cap', () => {
    for (const out of bothOffsets((text) => renderEditHint({ target: 'src/a.js', memory: [{ doc: { id: 'n', text } }] }))) {
      expect(out.isWellFormed()).toBe(true);
    }
    for (const maxChars of [597, 598]) {
      expect(renderEditHint({ target: emoji, neighbours: { tests: ['t.js'] }, maxChars }).isWellFormed()).toBe(true);
    }
  });

  it('memory hit snippets', () => {
    for (const out of bothOffsets((text) => buildMemoryHit({ text }).snippet)) expect(out.isWellFormed()).toBe(true);
    for (const out of bothOffsets((text) => buildMarkdownHit({ id: 'x', text }).snippet)) expect(out.isWellFormed()).toBe(true);
  });

  it('session episode summary', () => {
    const cut = (taskPrompt) => buildEpisode(
      { taskPrompt, writeSucceeded: true, receipts: [{ kind: 'write', success: true, file: 'a.js' }] },
      { projectRoot: tmp },
    ).text;
    for (const out of bothOffsets(cut)) expect(out.isWellFormed()).toBe(true);
  });

  it('reinject previous-context line, through the real hook', async () => {
    const id = 'prj_aaaaaaaaaaaaaaaa';
    await fs.mkdir(path.join(home, '.ukit/storage/projects'), { recursive: true });
    await fs.writeFile(path.join(home, '.ukit/storage/projects/registry.json'), JSON.stringify({
      schemaVersion: 1, projects: { [id]: { roots: [tmp], gitCommonDirs: [], aliases: [] } }, aliasIndex: {},
    }));
    await put('.ukit/storage/config.json', { memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 400 } });
    const head = 'zebrafish cache rule ';
    const text = `${head}${'x'.repeat(116 - head.length)}${'\u{1F600}'.repeat(6)}`;
    await put('.ukit/storage/memory/v2/records.json', {
      schemaVersion: 2,
      records: [{
        id: 'mem_111111111111', type: 'project_rule', scope: 'repo', text, provenance: 'manual', source_fingerprint: null,
        confidence: 1, created_by: 'test', created_at: Date.now() - 1000, valid_until: null, status: 'active', project_id: id, meta: {},
      }],
    });
    await put('.claude/ukit/skill-router-state.json', {
      ts: Date.now(),
      routingContext: { taskType: 'non-trivial', promptText: 'zebrafish rule', lastExplicitUserPromptText: 'zebrafish rule' },
      routeSummary: { line: 'task=non-trivial' },
    });
    const out = execFileSync(REINJECT_HOOK, [], {
      cwd: tmp, input: '', encoding: 'utf8', timeout: 20000,
      env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_PROJECT_DIR: tmp },
    });
    const line = out.split('\n').find((l) => l.includes('Previous context')) ?? '';
    expect(line).toContain('zebrafish');
    expect(line).not.toContain('�');
    expect(line.isWellFormed()).toBe(true);
  });
});

// Every comparison normalizes both sides when it runs, so records already on disk in NFD keep working.
describe('memory stored decomposed (NFD) matches composed (NFC) input', () => {
  const sentence = 'Luôn kiểm thử đường dẫn tiếng Việt';
  const nfc = (s) => s.normalize('NFC');
  const nfd = (s) => s.normalize('NFD');

  it('legacy search lane finds the stored record', async () => {
    // autoMigrate off keeps the v1 lane, the one that matches with retrieval.js normalize().
    await put('.ukit/storage/config.json', { memoryV2: { autoMigrate: false } });
    await put('.ukit/storage/memory/projects/demo.json', { id: 'demo', conventions: [nfd(sentence)], decisions: [] });
    const hits = await search(nfc('kiểm thử'), 'project', 5, { projectRoot: tmp, projectId: 'demo', homeDir: home });
    expect(hits.map((hit) => hit.id)).toEqual(['project:demo']);
  });

  it('hygiene sees one decision, not a conflict, and still sees a real change', () => {
    const stored = { id: 'a', what: nfd('dùng postgresql'), when: 1 };
    const same = { id: 'b', what: nfc('dùng postgresql'), when: 2 };
    expect(detectConflict(same, [stored])).toBeNull();
    expect(detectConflict({ id: 'c', what: nfc('dùng mysql') }, [stored])?.id).toBe('a');
    const out = runHygiene({ decisions: [{ ...stored }, { ...same }] }, {});
    const decisions = (out.projectMemory ?? out.memory ?? out).decisions;
    expect(decisions).toHaveLength(2);
    expect(decisions.some((d) => d.supersededBy)).toBe(false);
  });

  it('a pattern candidate is not proposed twice', async () => {
    const first = await proposePatternCandidate(tmp, 'demo', { text: nfd(sentence), category: 'c' }, { homeDir: home });
    const second = await proposePatternCandidate(tmp, 'demo', { text: nfc(sentence), category: 'c' }, { homeDir: home });
    expect(second.id).toBe(first.id);
  });

  it('write classification: duplicate, other scope, and supersede by id', () => {
    const stored = { id: 'r1', status: 'active', text: nfd(sentence), scope: 'repo', project_id: 'p', evidence: [] };
    const write = (extra) => classifyWrite({ text: nfc(sentence), scope: 'repo', project_id: 'p', ...extra }, [stored]);
    expect(write({})).toMatchObject({ action: 'NOOP', targetId: 'r1' });
    expect(write({ scope: 'user' })).toMatchObject({ action: 'REVIEW', reason: 'scope-ambiguous' });
    expect(write({ text: 'rule mới', supersedes: ['r1'] })).toMatchObject({ action: 'SUPERSEDE', targetId: 'r1' });
  });
});

describe('forgetting a record on a CRLF topic page', () => {
  const page = (notes) => [
    '# src/a', '', '## Notes naming this module', '- [record:mem_gone] note about src/a/x.js', '',
    '## Evidence', `- notes: ${notes}`, '',
  ].join('\r\n');

  it.each([
    ['last of two ids', 'record:mem_keep, record:mem_gone'],
    ['only id', 'record:mem_gone'],
  ])('removes the id (%s) and keeps CRLF', async (_name, notes) => {
    const file = await put('docs/memory/topics/src-a.md', page(notes));
    const res = await scrubTopicNotes(tmp, ['mem_gone']);
    expect(res.failed).toEqual([]);
    const text = await fs.readFile(file, 'utf8');
    expect(text).not.toContain('mem_gone');
    expect(text).not.toMatch(/(?<!\r)\n/);
    expect(text.includes('record:mem_keep')).toBe(notes.includes('mem_keep'));
  });
});

describe('failure patterns of commands run after cd', () => {
  async function mine(commands) {
    await put('.ukit/storage/cache/exec-ledger/a.json', {
      sessionId: 's1', receipts: commands.map((command) => ({ kind: 'verification', success: false, command })),
    });
    const { patterns } = await mineFailurePatterns(tmp);
    return patterns.map((p) => [p.signature, p.count, classifyPattern(p)]);
  }

  it('groups by the real command, so different runners stay apart', async () => {
    expect(await mine(['cd /a && yarn test', 'cd /a && yarn lint', 'cd /c && yarn test', 'cd /c && yarn lint']))
      .toEqual([['yarn lint', 2, 'lesson'], ['yarn test', 2, 'lesson']]);
  });

  it('handles a quoted directory with a space and `;`', async () => {
    expect(await mine(['cd "/a b" && npm test', "cd '/c d'; npm test"])).toEqual([['npm test', 2, 'lesson']]);
  });

  it('stays fast on a long quoted command that never reaches a separator', async () => {
    const command = `cd ${'"a b" '.repeat(200)}"`;
    const started = performance.now();
    await mine([command, command]);
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it('leaves a bare cd as noise', async () => {
    expect(await mine(['cd /a', 'cd /b'])).toEqual([['cd <arg>', 2, 'noise']]);
  });
});
