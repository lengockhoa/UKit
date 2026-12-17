// @test-size small
// b28 lane D2 — recall and mission privacy fallback semantics: a material retrieval
// failure (a doc whose text cannot even be read by the ranker) degrades to the exact
// deterministic fallback (empty ranked, abstained) and recall recovers around a failing
// annotate step, the recall diagnosis gives clear status for what the installed adapter
// cannot observe (freshness unknown / watermark-missing for non-file evidence) and names
// excluded live records by reason, and mission prompt work stays attributable (redaction
// before persist with labels+counts only, sha of the original text, session/engine/origin
// attribution) while in-flight work is spooled to pending.jsonl and drained intact.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { recallForHook } from '../../../template_project/.claude/ukit/runtime/memory-recall.mjs';
import { diagnoseRecall, formatRecallDiagnosis } from '../../../src/core/memory/recallDiagnose.js';
import { addRecord, loadRecords } from '../../../src/core/memory/storeV2.js';
import { recordPrompt, getPrompt, readPromptText } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { ensureMission, missionDir, readEvents, drainSpool } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { withAsyncLock } from '../../../template_project/.claude/ukit/runtime/async-lock.mjs';
import { resolveProjectIdentity } from '../../../src/core/memory/projectIdentity.js';
import { resolveRecordFreshness } from '../../../src/core/memory/memoryFreshness.js';
import { buildDefaultRuntimeConfig } from '../../../src/core/runtimeConfig.js';

let base; let root; let home; let pid; let commitSha; let missionRootDir;

beforeAll(async () => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b28d-recall-')));
  root = path.join(base, 'proj');
  fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true });
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'proj-recall' }));
  fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), JSON.stringify(buildDefaultRuntimeConfig()));
  fs.writeFileSync(path.join(root, 'docs', 'notes.md'), '# notes\n');
  home = path.join(base, 'home');
  fs.mkdirSync(home);
  pid = (await resolveProjectIdentity(root, { homeDir: home, mint: true })).projectId;
  execSync('git init -q && git config user.email t@t && git config user.name t && git add docs/notes.md && git commit -qm omega', { cwd: root });
  commitSha = execSync('git rev-parse HEAD', { cwd: root }).toString().trim().slice(0, 7);
});

afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

describe('recall fallback, diagnosis status and mission attribution', () => {
  it('[V5-17:118] a doc the ranker cannot read degrades recall to its exact deterministic fallback (empty ranked, abstained) and recall recovers around a failing annotate step', async () => {
    // a doc whose text throws on read: a material failure inside the ranking lane.
    const unreadable = {};
    Object.defineProperty(unreadable, 'text', { get() { throw new Error('ranker cannot read this doc'); } });
    unreadable.id = 'mem-unreadable';
    unreadable.type = 'record';
    const good = { id: 'mem-good', type: 'record', text: 'omega retry lane recovers from a failing ranker without losing the query', provenance: 'docs/notes.md' };
    const failed = await recallForHook({ projectRoot: root, query: 'omega retry lane recovery', docs: [good, unreadable], limit: 2 });
    expect(failed.ranked).toEqual([]);
    expect(failed.abstained).toBe(true);
    expect(Array.isArray(failed.ranked)).toBe(true);
    expect(typeof failed.topScore).toBe('number');
    // recovery: the same lane with a healthy pool ranks and returns the query match.
    const ok = await recallForHook({ projectRoot: root, query: 'omega retry lane recovery', docs: [good], limit: 2 });
    expect(ok.ranked.length).toBeGreaterThan(0);
    expect(ok.ranked[0].doc.id).toBe('mem-good');
    // a failing annotate step never affects recall: the unannotated pool is kept and ranked.
    const annotateBoom = await recallForHook({
      projectRoot: root, query: 'omega retry lane recovery', docs: [good], limit: 2,
      annotate: async () => { throw new Error('annotate exploded'); },
    });
    expect(annotateBoom.ranked.length).toBeGreaterThan(0);
    expect(annotateBoom.ranked[0].doc.id).toBe('mem-good');
  });

  it('[V5-17:217] the recall diagnosis gives clear status for what cannot be observed (non-file evidence freshness unknown/watermark-missing) and names live excluded records by reason', async () => {
    const notesSt = await fsp.stat(path.join(root, 'docs', 'notes.md'));
    const fresh = await addRecord(root, {
      type: 'project_rule', scope: 'repo', text: 'omega diagnosis fresh rule cites its own notes file', createdBy: 'tester', projectId: pid,
      evidence: [{ kind: 'file', locator: 'docs/notes.md', observed_at: Date.now(), fingerprint: `fs:${notesSt.mtimeMs}:${notesSt.size}`, trust_tier: 'verified' }],
    }, { homeDir: home });
    const commitBacked = await addRecord(root, {
      type: 'project_rule', scope: 'repo', text: 'omega diagnosis commit backed fact about the release lane', createdBy: 'tester', projectId: pid,
      evidence: [{ kind: 'command', locator: commitSha, observed_at: Date.now(), fingerprint: null, trust_tier: 'verified' }],
    }, { homeDir: home });
    // ledger evidence has no watermark source on the shipped runtime lane.
    const ledgerBacked = await addRecord(root, {
      type: 'project_rule', scope: 'repo', text: 'omega diagnosis ledger backed note the adapter cannot recheck', createdBy: 'tester', projectId: pid,
      evidence: [{ kind: 'ledger', locator: 'ep-diagnostic-0001', observed_at: Date.now(), fingerprint: null, trust_tier: 'verified' }],
    }, { homeDir: home });
    const unverified = await addRecord(root, {
      type: 'project_rule', scope: 'repo', text: 'omega diagnosis unverified observation that must not surface as authoritative', createdBy: 'tester', projectId: pid,
      provenance: 'learning-observation',
    }, { homeDir: home });
    const diag = await diagnoseRecall('omega diagnosis', {
      projectRoot: root, projectId: pid, homeDir: home,
    });
    expect(diag.returned).toBe(3);
    const hitById = new Map(diag.hits.map((h) => [h.id, h]));
    expect(hitById.get(fresh.id).freshness).toBe('fresh');
    expect(hitById.get(fresh.id).projectMatch).toBe('match');
    // observable evidence gets an observed verdict: commit-backed evidence is
    // re-checked against the repo's git HEAD watermark → fresh.
    const commitHit = hitById.get(commitBacked.id);
    expect(commitHit.freshness).toBe('fresh');
    // clear status for the unobservable: ledger evidence has no watermark source on the
    // shipped lane, so its freshness is unknown with the exact detail — never guessed.
    const ledgerHit = hitById.get(ledgerBacked.id);
    expect(ledgerHit.freshness).toBe('unknown');
    expect(await resolveRecordFreshness((await loadRecords(root, { homeDir: home })).find((r) => r.id === ledgerBacked.id), { projectRoot: root }))
      .toEqual({ state: 'unknown', detail: 'watermark-missing' });
    // the excluded live record is named with its reason — status, never content.
    expect(diag.excluded.byReason['unverified-provenance']).toBe(1);
    expect(diag.excluded.idsByReason['unverified-provenance']).toEqual([unverified.id]);
    const rendered = formatRecallDiagnosis(diag);
    expect(rendered).toContain(`excluded ${unverified.id} reason=unverified-provenance`);
    expect(rendered).not.toContain('must not surface as authoritative');
  });

  it('[V5-17:212] mission prompts stay attributable: redaction happens before persist (labels+counts only, sha of the original), the record carries session/engine/origin, and an in-flight event is spooled and drained intact', async () => {
    const secret = 'hunter2supersecretvalue';
    const text = `omega mission prompt carrying password: ${secret} for the release`;
    const rec = await recordPrompt({ projectRoot: root, sessionKey: 'sess-28d', origin: 'user', engine: 'codex', text });
    expect(rec.ok).toBe(true);
    const prompt = rec.prompt;
    // redaction BEFORE persist: the stored text carries the label, never the value.
    expect(prompt.text).not.toContain(secret);
    expect(prompt.text).toContain('[REDACTED:credential assignment]');
    expect(prompt.redactions).toEqual([{ label: 'credential assignment', count: 1 }]);
    // the sha is of the ORIGINAL text so duplicates are detectable without storing secrets.
    expect(prompt.textSha256).toBe(crypto.createHash('sha256').update(text).digest('hex'));
    expect(getPrompt(root, rec.missionId, prompt.promptId)).toMatchObject({
      promptId: prompt.promptId, sessionKey: 'sess-28d', engine: 'codex', origin: 'user', ownerStop: false,
    });
    expect(readPromptText(root, rec.missionId, prompt)).toEqual({ text: prompt.text, complete: true });
    // in-flight: while the mission lock is held past the event deadline, the prompt event is
    // spooled to pending.jsonl with its attribution intact, then drained into the event log.
    const mid = rec.missionId;
    const lockPath = path.join(missionDir(root, mid), 'mission');
    const held = withAsyncLock(lockPath, { deadlineMs: 8000 }, async () => {
      const during = await recordPrompt({ projectRoot: root, sessionKey: 'sess-28d', origin: 'user', engine: 'codex', text: 'omega second prompt spooled while the mission lock is held' });
      expect(during.ok).toBe(true);
      expect(during.eventOk).toBe(false); // spooled, not applied
      const pending = await fsp.readFile(path.join(missionDir(root, mid), 'pending.jsonl'), 'utf8');
      const lines = pending.split('\n').filter(Boolean).map((l) => JSON.parse(l));
      const spooled = lines.find((l) => l.ref?.promptId === during.prompt.promptId);
      expect(spooled).toMatchObject({ kind: 'prompt', sessionKey: 'sess-28d', ref: { promptId: during.prompt.promptId } });
      return during.prompt.promptId;
    });
    const spooledId = (await held)?.value;
    expect(spooledId).toBeTruthy();
    const drained = await drainSpool(root, mid);
    expect(drained).toBeGreaterThanOrEqual(1);
    const events = readEvents(root, mid);
    const applied = events.find((e) => e.kind === 'prompt' && e.ref?.promptId === spooledId);
    expect(applied).toMatchObject({ kind: 'prompt', sessionKey: 'sess-28d', ref: { promptId: spooledId } });
    expect(applied.data.textSha256).toBe(crypto.createHash('sha256').update('omega second prompt spooled while the mission lock is held').digest('hex'));
  });
});
