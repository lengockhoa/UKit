// @test-size medium
// V5-05 wave 16 (N=3): the Vietnamese routing report (`ukit status --vi`) built from installed preset files and the
// validated runtime config: hosts, presets, Director binding, fallback and safe diagnosis.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runStatus } from '../../src/cli/commands/status.js';
import { buildStatusReport, formatStatusReport, formatStatusReportVi, inspectPresets, CANONICAL_PRESETS } from '../../src/core/status.js';
import { buildDefaultRuntimeConfig, resolveDirector } from '../../src/core/runtimeConfig.js';
import { mergeRuntimeConfigText } from '../../src/core/runtimeConfigMerge.js';
import { resolveWorkerRoute } from '../../template_project/.claude/ukit/runtime/mission/route-fallback.mjs';

const repo = path.resolve(import.meta.dirname, '../..');
let tmp;
let agentsSnapshot;
const cfgPath = () => path.join(tmp, '.ukit', 'storage', 'config.json');
const writeCfg = (c) => fs.writeFile(cfgPath(), JSON.stringify(c, null, 2));
const vi_ = async () => formatStatusReportVi(await buildStatusReport(tmp)).join('\n');

beforeAll(async () => {
  agentsSnapshot = await fs.mkdtemp(path.join(os.tmpdir(), 'w163-agents-'));
  await fs.cp(path.join(repo, 'template_project/.claude/agents'), agentsSnapshot, { recursive: true });
});
afterAll(async () => { await fs.rm(agentsSnapshot, { recursive: true, force: true }); });

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'w163-status-'));
  await fs.mkdir(path.join(tmp, '.ukit', 'storage', 'cache'), { recursive: true });
  await fs.mkdir(path.join(tmp, '.claude'), { recursive: true });
  await fs.cp(agentsSnapshot, path.join(tmp, '.claude/agents'), { recursive: true });
  await fs.writeFile(path.join(tmp, 'package.json'), JSON.stringify({ name: 'demo' }));
  await writeCfg({ version: '1.0.0', agent: 'claude-code' });
});
afterEach(async () => { await fs.rm(tmp, { recursive: true, force: true }); });

describe('V5-05 Vietnamese routing report', () => {
  // V5-05 #489
  it('all seven canonical presets are valid and duplicate-free in the shipped agent files', async () => {
    const p = await inspectPresets(tmp);
    expect(p).toEqual({ expected: 7, valid: 7, missing: [], invalid: [], duplicates: [] });
    expect(CANONICAL_PRESETS).toHaveLength(7);
    expect(await vi_()).toContain('Preset: 7/7 hợp lệ, không trùng lặp');
    expect(formatStatusReport(await buildStatusReport(tmp)).join('\n')).not.toMatch(/^Presets/m);
  });

  // V5-05 #489
  it('a duplicated name, a renamed file and a missing preset are each reported rather than counted valid', async () => {
    const dir = path.join(tmp, '.claude/agents');
    await fs.rm(path.join(dir, 'bug-debugger.md'));
    const body = await fs.readFile(path.join(dir, 'code-reviewer.md'), 'utf8');
    await fs.writeFile(path.join(dir, 'feature-implementer.md'), body); // canonical file declaring name: code-reviewer a second time
    const p = await inspectPresets(tmp);
    expect(p.missing).toEqual(['bug-debugger']);
    expect(p.invalid).toEqual(['feature-implementer']);
    expect(p.duplicates).toEqual(['code-reviewer']);
    expect(p.valid).toBe(5);
    const text = await vi_();
    expect(text).toContain('Preset: 5/7 hợp lệ; thiếu bug-debugger, sai định dạng feature-implementer, trùng code-reviewer');
    // The ordinary English report names the same problems and the files that compete for the name.
    expect(formatStatusReport(await buildStatusReport(tmp)).join('\n')).toContain('5/7 valid; missing bug-debugger; invalid feature-implementer; duplicate code-reviewer (code-reviewer.md, feature-implementer.md)');
  });

  it('custom agents are ignored and quoted names are accepted', async () => {
    const dir = path.join(tmp, '.claude/agents');
    await fs.writeFile(path.join(dir, 'my-custom.md'), '---\nname: other\n---\nbody');
    const f = path.join(dir, 'bug-debugger.md');
    const body = (await fs.readFile(f, 'utf8')).replace(/^name:.*$/m, 'name: "bug-debugger"');
    await fs.writeFile(f, body);
    await fs.writeFile(path.join(dir, 'code-reviewer.md'), (await fs.readFile(path.join(dir, 'code-reviewer.md'), 'utf8')).replace(/^name:.*$/m, "name: 'code-reviewer'"));
    expect(await inspectPresets(tmp)).toEqual({ expected: 7, valid: 7, missing: [], invalid: [], duplicates: [] });
  });

  it('a custom agent file that re-declares a canonical preset name is reported as a duplicate', async () => {
    const dir = path.join(tmp, '.claude/agents');
    await fs.copyFile(path.join(dir, 'code-reviewer.md'), path.join(dir, 'my-reviewer.md'));
    expect(await inspectPresets(tmp)).toEqual({ expected: 7, valid: 7, missing: [], invalid: [], duplicates: ['code-reviewer'] });
  });

  // V5-05 #227
  it('the report names the actual hosts, presets, active Director binding and fallback in Vietnamese', async () => {
    await fs.mkdir(path.join(tmp, '.codex'));
    await fs.writeFile(path.join(tmp, '.codex/settings.json'), '{}');
    await writeCfg({ version: '1.0.0', agent: 'claude-code', orchestration: { director: { engine: 'omp', model: 'my-model' }, routeFallback: { unavailable: { code: 'quota' }, prohibited: ['smart'] } } });
    const text = await vi_();
    expect(text).toContain('Host đang dùng: Claude Code, OpenAI Codex');
    expect(text).toContain('Director đang gắn: omp / model my-model');
    expect(text).toContain('Preset: 7/7 hợp lệ');
    expect(text).toContain('Dự phòng: không khả dụng code=quota; cấm smart');
  });

  // V5-05 #227
  it('with no fallback configured the report says so and the Director shows the host default model', async () => {
    const text = await vi_();
    expect(text).toContain('Director đang gắn: claude-code / model mặc định của host');
    expect(text).toContain('Dự phòng: không cấu hình (dùng tuyến ưu tiên)');
  });

  // C2: a null director.model reports the real host model, not the unused router.defaultModel
  it('a null Director model names the effective host model, settings.local.json over settings.json, in both languages', async () => {
    await fs.writeFile(path.join(tmp, '.claude/settings.json'), JSON.stringify({ model: 'opus' }));
    expect(await vi_()).toContain('Director đang gắn: claude-code / model mặc định của host (settings.json: opus)');
    await fs.writeFile(path.join(tmp, '.claude/settings.local.json'), JSON.stringify({ model: 'sonnet' }));
    const report = await buildStatusReport(tmp);
    expect(report.hostModel).toEqual({ value: 'sonnet', source: 'settings.local.json' });
    expect(formatStatusReport(report).join('\n')).toContain('Director:       claude-code / model host default (settings.local.json: sonnet)');
    expect(formatStatusReport(report).join('\n')).toContain('Router model:   ');
  });

  it('an explicit Director model is printed as is and a corrupt settings file never breaks the report', async () => {
    await writeCfg({ version: '1.0.0', agent: 'claude-code', orchestration: { director: { engine: 'claude-code', model: 'my-model' } } });
    await fs.writeFile(path.join(tmp, '.claude/settings.json'), '{ not json');
    expect(await vi_()).toContain('Director đang gắn: claude-code / model my-model');
  });

  // V5-05 #227
  it('the ukit status --vi entry point prints the Vietnamese report and the plain command stays English', async () => {
    const out = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((...a) => { out.push(a.join(' ')); });
    try {
      await runStatus({ projectRoot: tmp, argv: ['--vi'] });
      const viText = out.join('\n');
      out.length = 0;
      await runStatus({ projectRoot: tmp, argv: [] });
      expect(viText).toContain('Báo cáo định tuyến');
      expect(out.join('\n')).not.toContain('Báo cáo định tuyến');
      expect(out.join('\n')).toContain('Status');
    } finally { spy.mockRestore(); }
  });

  // V5-05 #491
  it('an unsupported saved Director engine is diagnosed and the resolved binding is the safe default, never the invalid value', async () => {
    await writeCfg({ version: '1.0.0', agent: 'claude-code', orchestration: { director: { engine: 'gemini', model: 'x' } } });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const report = await buildStatusReport(tmp);
      expect(report.director).toEqual({ engine: 'claude-code', model: null });
      expect(report.configErrors.join(' ')).toMatch(/director\.engine/);
      const text = formatStatusReportVi(report).join('\n');
      expect(text).toContain('Director đang gắn: claude-code / model mặc định của host');
      expect(text).toContain('Chẩn đoán Director: giá trị đã lưu (engine "gemini") không dùng được');
      expect(text).toContain('không khởi chạy với giá trị sai');
      expect(text).toMatch(/Chẩn đoán cấu hình: \d+ lỗi; .*director\.engine/);
      expect(text).not.toContain('gemini /');
    } finally { warn.mockRestore(); }
  });

  // V5-05 #491
  it('a valid config yields no diagnosis lines', async () => {
    const text = await vi_();
    expect(text).not.toContain('Chẩn đoán');
  });
});

describe('V5-05 Default and custom routing after the normal update merge', () => {
  const rendered = () => `${JSON.stringify(buildDefaultRuntimeConfig(), null, 2)}\n`;
  // V5-05 #490
  it('a Default config stays equivalent: Director and worker routing are identical before and after the update merge', () => {
    const before = buildDefaultRuntimeConfig();
    const m = mergeRuntimeConfigText(JSON.stringify(before), rendered());
    const after = buildDefaultRuntimeConfig(JSON.parse(m.text));
    expect(resolveDirector(after)).toEqual(resolveDirector(before));
    for (const tier of ['lite', 'code', 'smart']) expect(resolveWorkerRoute({ config: after, tier })).toEqual(resolveWorkerRoute({ config: before, tier }));
  });

  // V5-05 #490
  it('a custom config keeps its Director and fallback decisions through the merge and reroutes exactly as before', () => {
    const custom = buildDefaultRuntimeConfig({ orchestration: { director: { engine: 'codex', model: 'm1' }, routeFallback: { unavailable: { code: 'capacity' }, substitute: { code: 'smart' } } } });
    const m = mergeRuntimeConfigText(JSON.stringify(custom), rendered());
    expect(m.report.merged).toBe(true);
    const after = buildDefaultRuntimeConfig(JSON.parse(m.text));
    expect(resolveDirector(after)).toEqual({ engine: 'codex', model: 'm1' });
    const r = resolveWorkerRoute({ config: after, tier: 'code' });
    expect(r).toMatchObject({ tier: 'smart', preferred: 'code', substituted: true });
    expect(r).toEqual(resolveWorkerRoute({ config: custom, tier: 'code' }));
    // the custom config differs from Default, so equivalence above is not trivial
    expect(resolveWorkerRoute({ config: buildDefaultRuntimeConfig(), tier: 'code' }).substituted).toBe(false);
  });
});
