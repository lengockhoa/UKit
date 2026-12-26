// @test-size medium
// b27 lane A (V5-18 installed entry): one real install pipeline run (HOME isolated, in beforeAll) into a disposable consumer;
// the installed index CLIs, the CLI named by the managed project-intelligence Skill and the package source CLI are all run as
// real processes against separate temp git fixtures and compared. Cases: 6
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  SOURCE_INDEX_DIR, cleanTmp, cli, field, filesById, hits, idx, indexDir, makeRepo, query, read, refresh, symbol, symbolNames,
  symbolRows, write,
} from './_indexFixture.js';
import { openInstalledProject, treeBytes } from './_installedProject.js';

let ctx; let skillCmdPath; let skillIndexDir;
beforeAll(async () => {
  ctx = openInstalledProject('ukit-b27a-inst-');
  await ctx.install('9.9.0-b27a');
  const skill = fs.readFileSync(path.join(ctx.proj, '.claude/skills/project-intelligence/SKILL.md'), 'utf8');
  const m = skill.match(/node (\.claude\/ukit\/index\/refresh-index\.mjs)/); // the command the managed Skill tells the agent to run
  skillCmdPath = m ? path.join(ctx.proj, m[1]) : null;
  skillIndexDir = skillCmdPath ? path.dirname(skillCmdPath) : null;
}, 60000);
afterAll(() => ctx?.close());
afterEach(cleanTmp);

const entries = () => [
  ['package source CLI', { indexDir: SOURCE_INDEX_DIR }],
  ['installed CLI', { indexDir: ctx.installedIndexDir, cwd: ctx.proj }],
  ['managed Skill command', { indexDir: skillIndexDir, cwd: ctx.proj }],
];
const norm = (out, root) => out.split(root).join('<root>').replace(/\(index built [^)]*\)/g, '(index built <time>)').replace(/^snapshot: [\w-]{12} /gm, 'snapshot: <digest> ').split('\n').filter((l) => !/^(lastRefresh|generatedAt|indexDir)/.test(l)).join('\n');
const shape = (root) => ({
  files: Object.values(filesById(root)).map((f) => [f.filePath, f.sha256]).sort(),
  symbols: idx(root, 'symbols').items.map((s) => JSON.stringify(s)).sort(),
  imports: idx(root, 'imports').items.map((s) => JSON.stringify(s)).sort(),
  calls: idx(root, 'calls').items.map((s) => JSON.stringify(s)).sort(),
});

describe('b27 lane A: installed entry behaviour through real processes', () => {
  it('[V5-18:248] the managed Skill names a real installed CLI, and package, installed and Skill-named CLIs all refresh, query, outline and resolve symbols', () => {
    expect(skillCmdPath).not.toBeNull();
    expect(fs.existsSync(skillCmdPath)).toBe(true);
    expect(skillIndexDir).toBe(ctx.installedIndexDir);
    for (const [label, opts] of entries()) {
      const root = makeRepo();
      const r = refresh(root, [], opts);
      expect([label, r.status, field(r.out, 'mode'), field(r.out, 'files')]).toEqual([label, 0, 'full', '4']);
      const q = query(root, 'parseWidget', [], opts);
      expect([label, q.status, hits(q.out)[0]]).toEqual([label, 0, 'src/alpha.js']);
      expect(q.out).toContain('1: export function parseWidget()'); // the outline of the top hit
      expect([label, symbolRows(symbol(root, 'mergeSprocket', opts).out)]).toEqual([label, [{ name: 'mergeSprocket', file: 'src/gamma.js', line: 3 }]]);
    }
  });

  it('[V5-18:249] with a torn meta.json or files.json injected, every entry recovers: query rebuilds, a hinted refresh falls back to full', () => {
    for (const [label, opts] of entries()) {
      const root = makeRepo();
      refresh(root, [], opts);
      fs.writeFileSync(path.join(indexDir(root), 'meta.json'), '{"schemaVersion": 14, "gener');
      const q = query(root, 'parseWidget', [], opts);
      expect([label, q.status, q.out.includes('stale index refreshed'), hits(q.out)[0]]).toEqual([label, 0, true, 'src/alpha.js']);
      expect(JSON.parse(fs.readFileSync(path.join(indexDir(root), 'meta.json'), 'utf8')).sourceFingerprint.fileCount).toBe(4);
      fs.writeFileSync(path.join(indexDir(root), 'files.json'), '{"schemaVersion": 14, "items": [');
      const r = refresh(root, ['--changed', 'src/alpha.js'], opts);
      expect([label, field(r.out, 'mode'), field(r.out, 'incrementalFallbackReason')]).toEqual([label, 'full', 'previous-artifacts-unusable']);
      expect(Object.keys(filesById(root))).toHaveLength(4);
    }
  });

  it('[V5-18:251] when one file changes, the unrelated answers of every entry are identical before and after and the changed entry is refreshed', () => {
    for (const [label, opts] of entries()) {
      const root = makeRepo();
      refresh(root, [], opts);
      const unrelatedBefore = [symbolRows(symbol(root, 'dropLever', opts).out), symbolRows(symbol(root, 'renderGadget', opts).out), hits(query(root, 'dropLever', [], opts).out)[0]];
      write(root, 'src/alpha.js', 'export function parseWidgetRenamed() {\n  return 1;\n}\n');
      const r = refresh(root, ['--changed', 'src/alpha.js'], opts);
      expect([label, field(r.out, 'mode'), field(r.out, 'parsed'), field(r.out, 'reused')]).toEqual([label, 'incremental', '1', '3']);
      const unrelatedAfter = [symbolRows(symbol(root, 'dropLever', opts).out), symbolRows(symbol(root, 'renderGadget', opts).out), hits(query(root, 'dropLever', [], opts).out)[0]];
      expect([label, unrelatedAfter]).toEqual([label, unrelatedBefore]);
      expect(symbolNames(root)).toContain('parseWidgetRenamed');
      expect(symbolNames(root)).not.toContain('parseWidget');
    }
  });

  it('[V5-18:290] the ordinary installed refresh-index.mjs performs the hinted incremental refresh and reports the fallback reason', () => {
    const root = makeRepo();
    const opts = { indexDir: ctx.installedIndexDir, cwd: ctx.proj };
    refresh(root, [], opts);
    write(root, 'src/beta.js', 'export function renderGizmo() {\n  return 2;\n}\n');
    fs.rmSync(path.join(root, 'src/delta.js'));
    const r = refresh(root, ['--changed', 'src/beta.js,src/delta.js'], opts);
    expect(r.status).toBe(0);
    expect([field(r.out, 'mode'), field(r.out, 'parsed'), field(r.out, 'reused'), field(r.out, 'removed')]).toEqual(['incremental', '1', '2', '1']);
    expect(field(r.out, 'indexDir')).toBe(indexDir(root));
    expect(field(refresh(root, ['--changed', '../out.js'], opts).out, 'incrementalFallbackReason')).toBe('unsafe-changed-file-hints');
  });

  it('[V5-18:408] discriminator: no file of the package index tooling is missing or different in the install, and both copies answer identically', () => {
    const pkg = treeBytes(SOURCE_INDEX_DIR);
    const installed = treeBytes(ctx.installedIndexDir);
    const missing = Object.keys(pkg).filter((f) => !(f in installed));
    const differing = Object.keys(pkg).filter((f) => f in installed && !pkg[f].equals(installed[f]));
    expect({ missing, differing }).toEqual({ missing: [], differing: [] });
    const a = makeRepo(); const b = makeRepo();
    const outs = [[a, { indexDir: SOURCE_INDEX_DIR }], [b, { indexDir: ctx.installedIndexDir, cwd: ctx.proj }]].map(([root, opts]) => [
      norm(refresh(root, [], opts).out, root), norm(query(root, 'mergeSprocket', [], opts).out, root), norm(symbol(root, 'parseWidget', opts).out, root),
      norm(refresh(root, [], opts).out, root),
    ]);
    expect(outs[1]).toEqual(outs[0]);
    expect(outs[0][3]).toContain('skipped (cache fresh)');
  });

  it('[V5-18:419] a full versus a hinted refresh differ as the contract says, and the Skill-named command equals the package command for each', () => {
    const variants = { full: [], hinted: ['--changed', 'src/gamma.js'] };
    const seen = {};
    for (const [name, args] of Object.entries(variants)) {
      const results = entries().filter(([label]) => label !== 'installed CLI').map(([label, opts]) => {
        const root = makeRepo();
        if (name === 'hinted') refresh(root, [], opts); // the hinted variant needs a prior index to merge into
        if (name === 'hinted') write(root, 'src/gamma.js', `${read(root, 'src/gamma.js')}// touched\n`);
        const r = refresh(root, args, opts);
        return { label, mode: field(r.out, 'mode'), parsed: field(r.out, 'parsed'), reused: field(r.out, 'reused'), shape: shape(root) };
      });
      expect(results[1].label).toBe('managed Skill command');
      const { shape: s0, ...p0 } = results[0]; const { shape: s1, ...p1 } = results[1];
      expect({ ...p1, label: 'x' }).toEqual({ ...p0, label: 'x' });
      expect(s1).toEqual(s0);
      seen[name] = p1;
    }
    expect(seen.full).toMatchObject({ mode: 'full', parsed: '4', reused: '0' });
    expect(seen.hinted).toMatchObject({ mode: 'incremental', parsed: '1', reused: '3' });
  });
});
