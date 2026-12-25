// @test-size small
// Lane vi (batch 31) — contract scope of the owner-report-from-proof suite. The 78 per-row
// closure cases live in vi-owner-report-rows-a/b.test.js; these 9 infrastructure cases assert
// the write contract (only the two outputs change), input validation (the renderer refuses to
// render when required proof files are missing), the --check gate, the A-NN acceptance-matrix
// links, the section structure and the npm version line. Every ref the renderer cites must
// resolve to an existing repo-relative path. The beforeAll render and the assertion helpers
// are shared, verbatim, via vi-owner-report-helpers.mjs.
//
// Cases: 9 (infrastructure/contract cases — one literal it() per contract clause)
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ROOT, SCRIPT, MD, PROOF, MATRIX, WORKSTREAMS, VERSION, EVIDENCE_VERSION, HEAD_SHORT, DESCRIBE,
  state, render, cleanupRender, runRenderer, ledger, section, refTokens, refResolves,
} from './vi-owner-report-helpers.mjs';

beforeAll(() => {
  render();
});

afterAll(() => {
  cleanupRender();
});

describe('lane vi — owner-report-from-proof closes its rows by rendering from tracked proof', () => {
  it('(a) renders both outputs in Vietnamese with the honest-open rule stated', () => {
    expect(state.mdText).toContain('# UKit v5 — Báo cáo owner tổng hợp từ bằng chứng (report-from-proof)');
    expect(state.mdText).toContain('## 1. Phạm vi triển khai (implementation scope)');
    expect(state.mdText).toContain('## 2. Giữ test (test preservation)');
    expect(state.mdText).toContain('## 3. An toàn selector (selector safety)');
    expect(state.mdText).toContain('## 4. Benchmark (đo lường)');
    expect(state.mdText).toContain('## 5. Dọn dẹp (cleanup)');
    expect(state.mdText).toContain('## 6. Commit identity (danh tính commit)');
    expect(state.mdText).toContain('## 7. Phiên npm (npm version)');
    expect(state.mdText).toContain('## 8. Bằng chứng cài đặt (installation evidence)');
    expect(state.mdText).toContain('## 9. Giới hạn còn lại (remaining limitations)');
    expect(state.mdText).toContain('## 10. Trạng thái chi tiết theo workstream (V5-01 … V5-20)');
    expect(state.mdText).toContain('## 11. Kịch bản chấp nhận A-NN (liên kết ma trận)');
    expect(state.mdText).toContain('renderer không bịa bằng chứng');
    expect(state.mdText).toContain('chưa có bằng chứng');
  });

  it('(b) renders a section for every workstream V5-01 … V5-20 with its acceptance-matrix row', () => {
    const matrix = fs.readFileSync(path.join(ROOT, MATRIX), 'utf8').split('\n');
    for (const w of WORKSTREAMS) {
      expect(state.mdText, w).toMatch(new RegExp(`### ${w} — `));
      const line = section(w).split('\n').find((l) => l.startsWith('Hàng ma trận chấp nhận:'));
      if (line) {
        const n = Number(/#L(\d+)\.$/.exec(line)[1]);
        expect(matrix[n - 1], `${w} matrix row`).toContain(w);
      }
    }
  });

  it('(c) links every A-NN token to its acceptance-matrix row or states the honest open condition', () => {
    const ann = state.mdText.split('## 11. Kịch bản chấp nhận A-NN (liên kết ma trận)')[1];
    expect(ann).toBeTruthy();
    expect(ann, 'the rule is stated also when no code is open').toContain('không bịa liên kết');
    const linked = [...ann.matchAll(/^- (V5-\d\d) (A\d{2}) → hàng ma trận chấp nhận ref:docs\/release\/v5-acceptance-matrix\.md#L(\d+)$/gm)];
    const open = [...ann.matchAll(/^- (V5-\d\d) (A\d{2}) — chưa có bằng chứng trong ma trận chấp nhận; điều kiện mở giữ trong gap ledger của dòng (\d+) \(ref:[^)]+\)$/gm)];
    // the codes the open checklist rows still name; the list shrinks to nothing as those rows close
    const named = WORKSTREAMS.flatMap((w) => [...new Set(ledger(w).requirements.filter((r) => Number(r.id) >= 470 && Number(r.id) <= 500)
      .flatMap((r) => String(r.gap ?? '').match(/\bA\d{2}\b/g) ?? []))].map((token) => `${w} ${token}`)).sort();
    expect([...linked, ...open].map(([, w, token]) => `${w} ${token}`).sort(), 'every token resolved one way').toEqual(named);
    const matrix = fs.readFileSync(path.join(ROOT, MATRIX), 'utf8').split('\n');
    for (const [, w, token, lineNo] of linked) {
      expect(matrix[Number(lineNo) - 1], `${w} ${token} matrix row`).toContain(token);
    }
    for (const [, w, token, rowId] of open) {
      const req = ledger(w).requirements.find((r) => r.id === rowId);
      expect(String(req?.gap ?? ''), `${w} ${token} gap holds the condition`).toContain(token);
    }
    // every rendered token is a well-formed A-NN reference (the honest-open branch renders
    // whenever a gap token has no matrix row — never an invented link)
    for (const m of ann.matchAll(/^- V5-\d\d (A\d{2}) /gm)) expect(m[1]).toMatch(/^A\d{2}$/);
  });

  it('(d) states the exact final candidate and the host/platform/fixture limits', () => {
    expect(state.mdText).toContain(`- Ứng viên cuối: \`@ngockhoale/ukit@${VERSION}\` @ commit \`${HEAD_SHORT}\` (describe \`${DESCRIBE}\``);
    expect(state.mdText).toContain('- Giới hạn xác minh: host ');
    expect(state.mdText).toContain('owner-gated CI');
    const impact = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/impact-bench.json'), 'utf8'));
    if (impact.host?.platform) expect(state.mdText).toContain(`host ${impact.host.platform}-${impact.host.arch}`);
  });

  it('(e) names remaining conditions with the owner-gated blocker and resume triggers', () => {
    const part = (md) => md.slice(md.indexOf('## 9. '), md.indexOf('## 10. '));
    const closed = (md, id) => { expect(part(md), `UVE:${id} is closed: no blocker is claimed`).not.toContain(`**UVE:${id}**`); };
    const open = (md, id, gap) => { expect(part(md), `UVE:${id} verbatim gap`).toMatch(new RegExp(`- \\*\\*UVE:${id}\\*\\* \\(\\w+\\) — blocker thật: `)); expect(part(md)).toContain(`gap nguyên văn từ ledger: "${gap}"`); };
    const rows = ledger('UVE').requirements.filter((r) => ['500', '800'].includes(r.id));
    expect(rows).toHaveLength(2);
    for (const r of rows) if (['done', 'na'].includes(r.status)) closed(state.mdText, r.id); else open(state.mdText, r.id, String(r.gap ?? ''));
    // the same renderer on a copy of the ledger in which both rows and one live row are open
    const top = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-vi-open-'));
    try {
      const link = (from, to, skip) => { fs.mkdirSync(to, { recursive: true }); for (const n of fs.readdirSync(from)) if (n !== skip && n !== '.git') fs.symlinkSync(path.join(from, n), path.join(to, n)); };
      const root = path.join(top, 'repo');
      link(ROOT, root, 'docs'); link(path.join(ROOT, 'docs'), path.join(root, 'docs'), 'release'); link(path.join(ROOT, 'docs/release'), path.join(root, 'docs/release'), 'v5-trace');
      fs.cpSync(path.join(ROOT, 'docs/release/v5-trace'), path.join(root, 'docs/release/v5-trace'), { recursive: true });
      const reopen = (w, id, gap) => { const f = path.join(root, `docs/release/v5-trace/${w}.json`); const d = JSON.parse(fs.readFileSync(f, 'utf8')); Object.assign(d.requirements.find((r) => r.id === id), { status: 'open', gap }); fs.writeFileSync(f, JSON.stringify(d)); };
      reopen('UVE', '500', 'gate C has no record'); reopen('UVE', '800', 'gate D has no record'); reopen('V5-04', '497', 'single host only');
      const out = path.join(top, 'out'); fs.mkdirSync(out);
      runRenderer(['--root', root, '--out-dir', out, '--evidence-version', EVIDENCE_VERSION]);
      const md = fs.readFileSync(fs.readdirSync(out, { recursive: true }).map((f) => path.join(out, String(f))).find((f) => f.endsWith('.md')), 'utf8');
      open(md, '500', 'gate C has no record'); open(md, '800', 'gate D has no record');
      expect(part(md)).toContain('3 điều kiện còn mở trong ledger');
      expect(part(md)).toContain('Hồ điều kiện live (live runs pool)');
      expect(part(md)).toContain('Hồ điều kiện đo lường (measure pool)');
      expect(part(md)).toContain('`V5-04:497` (open) — gap: "single host only"');
    } finally { fs.rmSync(top, { recursive: true, force: true }); }
    expect(state.mdText).toContain('owner dispatch');
    for (const wf of ['.github/workflows/uve-shadow.yml', '.github/workflows/cross-platform-ci.yml']) {
      expect(fs.existsSync(path.join(ROOT, wf)), `${wf} exists`).toBe(true);
      expect(state.mdText, `${wf} named as resume trigger`).toContain(wf);
    }
  });

  it('(f) --check exits 0 and every proof record resolves with a ledger-matching textSha', () => {
    const out = runRenderer(['--check']);
    expect(out).toContain('owner-report-from-proof --check PASS');
    expect(state.proofDoc.kind).toBe('ukit-v5-owner-summary-proof');
    expect(state.proofDoc.outputs).toEqual([MD, PROOF]);
    expect(state.proofDoc.proof.length, 'one proof record per rendered checklist + process-step row').toBe(264);
    for (const rec of state.proofDoc.proof) {
      const [w, id] = String(rec.item).split(':');
      const req = ledger(w).requirements.find((r) => r.id === id);
      expect(req, `${rec.item} in ledger`).toBeTruthy();
      expect(rec.textSha, `${rec.item} textSha`).toBe(req.textSha);
      expect(rec.refs.length, `${rec.item} cites refs`).toBeGreaterThan(0);
      for (const t of rec.refs) expect(refResolves(t), `${rec.item} ref ${t}`).toBe(true);
    }
  });

  it('(g) the renderer writes ONLY its two outputs — into the --out-dir, never the tracked tree (nothing in the repo changes)', () => {
    const snapshot = (dir, into) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) snapshot(p, into);
        else { const st = fs.statSync(p); into.set(path.relative(ROOT, p), `${st.size}:${st.mtimeMs}`); }
      }
      return into;
    };
    const before = snapshot(path.join(ROOT, 'docs/release'), new Map());
    snapshot(path.join(ROOT, 'template_project/.claude/ukit/runtime'), before);
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'b31-vi-write-contract-'));
    try {
      runRenderer(['--out-dir', outDir, '--evidence-version', EVIDENCE_VERSION]);
      const after = snapshot(path.join(ROOT, 'docs/release'), new Map());
      snapshot(path.join(ROOT, 'template_project/.claude/ukit/runtime'), after);
      const changed = [...after.keys()].filter((k) => before.get(k) !== after.get(k));
      expect(changed.sort(), 'zero tracked files change under --out-dir').toEqual([]);
      // the two canonical outputs appear in the out-dir and nowhere else was created there
      expect(fs.readFileSync(path.join(outDir, path.basename(MD)), 'utf8')).toContain('- Hợp đồng render:');
      expect(fs.existsSync(path.join(outDir, path.basename(PROOF))), 'proof output in the out-dir').toBe(true);
      const created = fs.readdirSync(outDir).sort();
      expect(created, 'only the two outputs in the out-dir').toEqual([path.basename(MD), path.basename(PROOF)].sort());
    } finally {
      fs.rmSync(outDir, { recursive: true, force: true });
    }
    expect(state.mdText).toContain(`- Hợp đồng render: script chỉ ghi \`${MD}\` và \`${PROOF}\`; không tạo tệp tạm, không ghi vào \`.ukit/\`, \`template_project/\` hay bất kỳ thư mục nào khác (V5-20:211).`);
  });

  it('(h) the npm version line matches package.json and cites the committed consumer evidence', () => {
    const m = /- Phiên npm hiện hành: `([^`]+)` — bằng chứng: (.+)$/m.exec(state.mdText);
    expect(m, 'npm version line').toBeTruthy();
    expect(m[1]).toBe(EVIDENCE_VERSION);
    expect(m[2]).toContain('ref:docs/release/registry-consumer-evidence/');
    for (const t of refTokens(m[0])) expect(refResolves(t), `ref ${t}`).toBe(true);
    expect(state.mdText).toContain(`- Gói (package): \`package.json\` phiên bản \`${VERSION}\` (ref:package.json).`);
  });

  it('refuses to render and writes nothing when required proof files are missing (V5-20:216 input validation)', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'b31-vi-refuse-'));
    try {
      fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: '@ngockhoale/ukit', version: VERSION, private: true }));
      let failed = false;
      try {
        execFileSync('node', [path.join(ROOT, SCRIPT), '--root', tmp], { cwd: ROOT, timeout: 60_000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (e) {
        failed = true;
        expect(`${e.stderr}${e.stdout}`).toContain('refusing to render — missing required proof files');
      }
      expect(failed, 'renderer exits non-zero on missing proof').toBe(true);
      expect(fs.existsSync(path.join(tmp, MD)), 'no md output in the refused root').toBe(false);
      expect(fs.existsSync(path.join(tmp, PROOF)), 'no proof output in the refused root').toBe(false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
