#!/usr/bin/env node
// Memory recall gold bench (release 3.5.1, workstream B).
//
// Asks every question in scripts/bench/memoryGold.json through the real recall
// entry point and reports:
//   answerInTop3Rate - answerable questions whose answering docs/MEMORY.md
//                      bullet is among the first 3 rendered recall lines
//   abstentionRate   - no-answer questions for which recall returned nothing
//
// Modes: `cli` spawns `node bin/ukit memory recall <q>` (the real entry point,
// default) and `inproc` calls getContextInjection with the arguments the CLI
// passes (hermetic unit test).
//
// Usage: node scripts/bench/memory-gold.mjs [--root <dir>] [--mode cli|inproc]
//          [--out <report.json>] [--label <text>]

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const GOLD_PATH = path.join(REPO_ROOT, 'scripts/bench/memoryGold.json');
const EMPTY_MARKER = 'No relevant memory context found';

export function loadGold(goldPath = GOLD_PATH) {
  return JSON.parse(fs.readFileSync(goldPath, 'utf8'));
}

// Line of the single top-level bullet containing `answer`; null when the
// answer is missing or ambiguous (a gold-set defect, reported not hidden).
// `markdown` is a string (single file, legacy) or [{ file, text }] (core + detail
// files, 3.5.4). The answer must sit in exactly one bullet across all of them.
export function locateAnswer(markdown, answer, defaultFile = null) {
  const files = typeof markdown === 'string' ? [{ file: defaultFile, text: markdown }] : markdown;
  const hits = [];
  for (const { file, text } of files) {
    const lines = text.split('\n');
    lines.forEach((line, idx) => {
      if (/^- /.test(line) && line.includes(answer)) hits.push({ file, line: idx + 1, text: line });
    });
  }
  if (hits.length === 1) return hits[0];
  // A moved note appears verbatim in one detail file and, shortened, as a pointer
  // line in the core (files[0]). The detail bullet is the answer; recalling either
  // line reaches it. Two hits inside detail files stay ambiguous (a gold defect).
  const detail = hits.filter((h) => h.file !== files[0]?.file);
  if (files.length > 1 && detail.length === 1) return { ...detail[0], alsoIn: hits.filter((h) => h !== detail[0]) };
  return null;
}

function loadCorpus(root, gold) {
  const names = Array.isArray(gold.sources) && gold.sources.length > 0 ? gold.sources : [gold.source];
  return names.flatMap((file) => {
    try { return [{ file, text: fs.readFileSync(path.join(root, file), 'utf8') }]; } catch { return []; }
  });
}

function recallLines(output) {
  return String(output ?? '').split('\n').filter((line) => line.startsWith('- '));
}

// A rendered line answers when it cites `path:line` of the bullet, or (for
// pre-citation output) quotes the bullet's opening text.
function lineAnswers(renderedLine, source, located) {
  if ((located.alsoIn ?? []).some((alt) => lineAnswers(renderedLine, alt.file, alt))) return true;
  if (new RegExp(`${source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:\\s?${located.line}(?!\\d)`).test(renderedLine)) return true;
  const head = located.text.replace(/^- /, '').slice(0, 60);
  return renderedLine.includes(head);
}

function askCli(root, query) {
  const res = spawnSync(process.execPath, [path.join(REPO_ROOT, 'bin/ukit'), 'memory', 'recall', query], {
    cwd: root,
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, UKIT_NO_UPDATE_CHECK: '1' },
  });
  return `${res.stdout ?? ''}`;
}

async function makeInprocAsk(root) {
  const imp = (rel) => import(pathToFileURL(path.join(REPO_ROOT, rel)).href);
  const { getContextInjection } = await imp('src/core/memory/retrieval.js');
  const { inspectRuntimeConfig } = await imp('src/core/runtimeConfig.js');
  const { detectProjectContext } = await imp('src/context/detectProjectContext.js').catch(() => ({}));
  return async (query) => {
    const cfg = (await inspectRuntimeConfig(root, {})).config;
    const project = typeof detectProjectContext === 'function'
      ? (await detectProjectContext(root, {})).project
      : { id: null, aliases: [] };
    const out = await getContextInjection(query, project.id ?? null, {
      projectAliases: project.aliases ?? [],
      projectRoot: root,
      maxTokens: cfg.memory.maxInjectionTokens,
      promptCache: false,
      inputCompression: Boolean(cfg.tokenPipeline?.inputCompression),
    });
    return out || `[UKit] ${EMPTY_MARKER}.`;
  };
}

// The default run is lexical (validity lane off): against a live checkout the
// lane would write anchors.json into the repo and the score would drift with
// unrelated edits. `validity: true` is only for scripts/bench/memory-gold-validity.mjs,
// which runs it in a temp copy.
export async function runGold({
  root = REPO_ROOT, mode = 'cli', goldPath = GOLD_PATH, validity = false,
} = {}) {
  if (validity) delete process.env.UKIT_MEMORY_VALIDITY;
  else process.env.UKIT_MEMORY_VALIDITY = '0';
  const gold = loadGold(goldPath);
  const markdown = loadCorpus(root, gold);
  const ask = mode === 'inproc' ? await makeInprocAsk(root) : async (q) => askCli(root, q);

  const answerable = [];
  for (const q of gold.questions) {
    const located = locateAnswer(markdown, q.answer);
    const lines = recallLines(await ask(q.query));
    const idx = located ? lines.findIndex((l) => lineAnswers(l, located.file, located)) : -1;
    answerable.push({
      id: q.id,
      located: located?.line ?? null,
      defect: located ? null : 'answer-not-located-or-ambiguous',
      rank: idx >= 0 ? idx + 1 : null,
      hit: idx >= 0 && idx < 3,
      returned: lines.length,
    });
  }
  const abstain = [];
  for (const q of gold.noAnswer) {
    const lines = recallLines(await ask(q.query));
    abstain.push({ id: q.id, returned: lines.length, empty: lines.length === 0 });
  }
  // 3.5.3 code-anchor set: the question names a file or a symbol, few words shared
  // with the note. Reported separately; the headline numbers above never include it.
  const anchorRows = [];
  for (const q of gold.anchorQuestions ?? []) {
    const located = locateAnswer(markdown, q.answer);
    const lines = recallLines(await ask(q.query));
    const idx = located ? lines.findIndex((l) => lineAnswers(l, located.file, located)) : -1;
    anchorRows.push({ id: q.id, rank: idx >= 0 ? idx + 1 : null, hit: idx >= 0 && idx < 3, defect: located ? null : 'answer-not-located-or-ambiguous' });
  }
  const anchorAbstain = [];
  for (const q of gold.anchorNoAnswer ?? []) {
    const lines = recallLines(await ask(q.query));
    anchorAbstain.push({ id: q.id, returned: lines.length, empty: lines.length === 0 });
  }
  // 3.5.5 module-orientation set: answered when a top-3 line names the expected key file.
  const topicRows = [];
  for (const q of gold.topicQuestions ?? []) {
    const lines = recallLines(await ask(q.query));
    // A line answers when it names the file, or cites a topic page that lists it
    // (the 160-char recall line cannot carry every key file; the page is the pointer).
    const idx = lines.findIndex((l) => {
      if (l.includes(q.expectFile) || l.includes(q.expectFile.split('/').pop())) return true;
      const page = /(docs\/memory\/topics\/[A-Za-z0-9._-]+\.md)/.exec(l)?.[1];
      if (!page) return false;
      try { return fs.readFileSync(path.join(root, page), 'utf8').includes(q.expectFile); } catch { return false; }
    });
    // Strict: the returned line itself must name the expected file (or its basename).
    const sidx = lines.findIndex((l) => l.includes(q.expectFile) || l.includes(q.expectFile.split('/').pop()));
    topicRows.push({ id: q.id, rank: idx >= 0 ? idx + 1 : null, hit: idx >= 0 && idx < 3, strictHit: sidx >= 0 && sidx < 3, lines: lines.slice(0, 3) });
  }
  const hits = answerable.filter((r) => r.hit).length;
  const abstained = abstain.filter((r) => r.empty).length;
  return {
    topic: {
      questions: topicRows.length,
      inTop3: topicRows.filter((r) => r.hit).length,
      failing: topicRows.filter((r) => !r.hit).map((r) => r.id),
      strictInTop3: topicRows.filter((r) => r.strictHit).length,
      strictFailing: topicRows.filter((r) => !r.strictHit).map((r) => r.id),
      sample: topicRows.map((r) => ({ id: r.id, lines: r.lines })),
    },
    anchor: {
      questions: anchorRows.length,
      inTop3: anchorRows.filter((r) => r.hit).length,
      failing: anchorRows.filter((r) => !r.hit).map((r) => r.id),
      defects: anchorRows.filter((r) => r.defect).map((r) => r.id),
      noAnswer: anchorAbstain.length,
      abstained: anchorAbstain.filter((r) => r.empty).length,
      nonAbstained: anchorAbstain.filter((r) => !r.empty).map((r) => r.id),
    },
    mode,
    answerable: answerable.length,
    answerInTop3: hits,
    answerInTop3Rate: Number((hits / answerable.length).toFixed(4)),
    noAnswer: abstain.length,
    abstained,
    abstentionRate: Number((abstained / abstain.length).toFixed(4)),
    failingAnswerable: answerable.filter((r) => !r.hit).map((r) => r.id),
    nonAbstained: abstain.filter((r) => !r.empty).map((r) => r.id),
    defects: answerable.filter((r) => r.defect).map((r) => r.id),
    details: { answerable, abstain },
  };
}

// V5-17 stale set: replay each case's steps through the real store APIs (temp project, temp HOME,
// persisted BM25 index warmed before the mutation) and score expectTop / expectAbsent on search().
export async function runStale(goldPath = GOLD_PATH) {
  const fsm = await import('node:fs');
  const os = await import('node:os');
  const imp = (rel) => import(pathToFileURL(path.join(REPO_ROOT, rel)).href);
  const { resolveProjectIdentity } = await imp('src/core/memory/projectIdentity.js');
  const { addRecord, updateRecord } = await imp('src/core/memory/storeV2.js');
  const { forgetMemoryItem } = await imp('src/core/memory/store.js');
  const { search } = await imp('src/core/memory/retrieval.js');
  const cases = loadGold(goldPath).staleCases ?? [];
  const rows = [];
  for (const c of cases) {
    const base = fsm.mkdtempSync(path.join(os.tmpdir(), 'ukit-stale-bench-'));
    try {
      const homeDir = path.join(base, 'home'); fsm.mkdirSync(homeDir);
      const root = path.join(base, 'app'); fsm.mkdirSync(root);
      fsm.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'app' }));
      const { projectId } = await resolveProjectIdentity(root, { homeDir });
      const recall = async () => (await search(c.query, 'all', 8, { projectRoot: root, projectId, homeDir, now: 1 })).map((h) => h.id);
      const refs = {};
      for (const st of c.steps) {
        if (st.op === 'add') {
          refs[st.ref] = (await addRecord(root, { type: 'project_rule', scope: 'repo', text: st.text, createdBy: 'bench', projectId, ...(st.supersedes ? { supersedes: st.supersedes.map((r) => refs[r].id) } : {}) }, { homeDir })).id;
        } else if (st.op === 'warm') await recall();
        else if (st.op === 'forget') await forgetMemoryItem(root, refs[st.ref], { homeDir });
        else if (st.op === 'update') await updateRecord(root, refs[st.ref], { text: st.text }, { homeDir });
      }
      const got = await recall();
      const topOk = !c.expectTop || got[0] === refs[c.expectTop];
      const absentOk = (c.expectAbsent ?? []).every((r) => !got.includes(refs[r]));
      rows.push({ id: c.id, kind: c.kind, pass: topOk && absentOk, topOk, absentOk });
    } catch (error) {
      rows.push({ id: c.id, kind: c.kind, pass: false, error: String(error?.message ?? error) });
    } finally { fsm.rmSync(base, { recursive: true, force: true }); }
  }
  return { cases: rows.length, passed: rows.filter((r) => r.pass).length, failing: rows.filter((r) => !r.pass).map((r) => r.id), rows };
}

async function main() {
  const args = process.argv.slice(2);
  const opts = { root: REPO_ROOT, mode: 'cli', out: null, label: '' };
  for (let i = 0; i < args.length; i += 1) {
    const take = () => {
      i += 1;
      if (i >= args.length) { console.error(`Missing value for ${args[i - 1]}`); process.exit(1); }
      return args[i];
    };
    if (args[i] === '--root') opts.root = path.resolve(take());
    else if (args[i] === '--mode') opts.mode = take();
    else if (args[i] === '--out') opts.out = take();
    else if (args[i] === '--label') opts.label = take();
    else { console.error(`Unknown argument: ${args[i]}`); process.exit(1); }
  }
  const report = { label: opts.label, ...(await runGold(opts)) };
  report.stale = await runStale();
  const { details, ...summary } = report;
  console.log(JSON.stringify(summary, null, 2));
  if (opts.out) fs.writeFileSync(opts.out, `${JSON.stringify(report, null, 2)}\n`);
}

const invoked = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : null;
if (invoked === import.meta.url) {
  main().catch((error) => { console.error(error); process.exit(2); });
}
