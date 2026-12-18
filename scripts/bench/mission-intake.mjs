#!/usr/bin/env node
// mission-intake.mjs (V5-01) — wall time + journal size of mission master intake (hooks.captureStep:
// journal prompt -> whole-text requirement extraction -> graph persist). Deterministic synthetic master.
//   node scripts/bench/mission-intake.mjs [--sentences 750] [--runs 5] [--master <file>]
// Numbers are host-dependent. A --master file is only read, never copied.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MISSION = '../../template_project/.claude/ukit/runtime/mission/';

export function syntheticMaster(sentences = 750) {
  const en = ['The system must validate input field %d before saving.', 'Add an export button to report %d.', 'Users should see an error when step %d fails.', 'Fix the crash in module %d when the list is empty.'];
  const vi = ['Hệ thống phải kiểm tra trường %d trước khi lưu.', 'Thêm nút xuất báo cáo cho mục %d.', 'Người dùng cần thấy lỗi khi bước %d thất bại.', 'Sửa lỗi treo ở mô-đun %d khi danh sách rỗng.'];
  const out = [];
  for (let i = 0; i < sentences; i++) {
    const t = (i % 2 ? vi : en)[(i >> 1) % 4].replace('%d', String(i + 1));
    out.push(i % 3 === 0 ? `${Math.floor(i / 3) + 1}. ${t}` : t);
  }
  return out.join('\n');
}

function dirBytes(dir) {
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    n += e.isDirectory() ? dirBytes(p) : fs.statSync(p).size;
  }
  return n;
}

export async function measureOnce(text) {
  const hooks = await import(MISSION + 'hooks.mjs');
  const store = await import(MISSION + 'store.mjs');
  const graphMod = await import(MISSION + 'graph.mjs');
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mission-intake-'));
  try {
    const t0 = process.hrtime.bigint();
    await hooks.captureStep({ projectRoot, payload: { prompt: text, session_id: 'bench', ukit_harness: 'codex' } });
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    const mid = store.readActive(projectRoot)?.activeMissionId || null;
    const dir = mid ? store.missionDir(projectRoot, mid) : store.missionRoot(projectRoot);
    const g = mid ? await graphMod.loadGraph({ projectRoot, missionId: mid }) : null;
    const reqs = g ? g.snapshot().reqs : [];
    return { ms, journalBytes: fs.existsSync(dir) ? dirBytes(dir) : 0, requirements: Array.isArray(reqs) ? reqs.length : Object.keys(reqs || {}).length };
  } finally { fs.rmSync(projectRoot, { recursive: true, force: true }); }
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

export async function bench({ text, runs = 5 } = {}) {
  const rs = [];
  for (let i = 0; i < runs; i++) rs.push(await measureOnce(text));
  return { runs, medianMs: Math.round(median(rs.map((r) => r.ms))), minMs: Math.round(Math.min(...rs.map((r) => r.ms))), maxMs: Math.round(Math.max(...rs.map((r) => r.ms))), journalBytes: median(rs.map((r) => r.journalBytes)), requirements: rs[0].requirements };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  const opt = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  const runs = Number(opt('--runs', 5));
  const mf = opt('--master', null);
  const text = mf ? fs.readFileSync(mf, 'utf8').trim() : syntheticMaster(Number(opt('--sentences', 750)));
  const r = await bench({ text, runs });
  console.log(JSON.stringify({ source: mf ? 'file' : 'synthetic', sentences: mf ? null : Number(opt('--sentences', 750)), chars: text.length, hostDependent: true, ...r }, null, 2));
}
