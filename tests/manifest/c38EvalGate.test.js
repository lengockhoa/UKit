import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'yaml';
import { buildTemplateVariables } from '../../src/render/buildVariables.js';
import { renderTemplateString } from '../../src/render/renderTemplate.js';

// TASK-003 / FR-004 — omp `tools.approval.eval` rendered from the
// `orchestration.allowUnsafeEval` knob: `allow` only on explicit opt-in, else
// `deny` (never `prompt` — prompts dead-end under unattended, SPEC §14).

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OMP_TEMPLATE = path.join(repoRoot, 'template_project', '.omp', 'config.yml');

function baseVariables(runtimeConfig) {
  return buildTemplateVariables({
    projectContext: {
      project: { name: 'fixture', root: '/fixture' },
      runtime: { packageManager: 'yarn', os: 'darwin', nodeVersion: 'v22.0.0' },
    },
    stackContext: { detectedPacks: ['core'], flags: {} },
    packageVersion: '0.0.0-test',
    providerContext: {},
    runtimeConfig,
  });
}

function renderOmpConfig(runtimeConfig) {
  const rendered = renderTemplateString(
    fs.readFileSync(OMP_TEMPLATE, 'utf8'),
    baseVariables(runtimeConfig),
  );
  return { rendered, parsed: yaml.parse(rendered) };
}

describe('C38 — omp eval approval gated by orchestration.allowUnsafeEval', () => {
  it('template declares eval via the omp.evalApproval render token', () => {
    const raw = fs.readFileSync(OMP_TEMPLATE, 'utf8');
    const evalLine = raw.split('\n').find((l) => /^\s+eval:/.test(l));
    expect(evalLine).toBeDefined();
    expect(evalLine).toContain('{{omp.evalApproval}}');
  });

  it('renders eval: deny when the knob is absent or false', () => {
    for (const runtimeConfig of [
      undefined,
      {},
      { orchestration: {} },
      { orchestration: { allowUnsafeEval: false } },
    ]) {
      const { rendered, parsed } = renderOmpConfig(runtimeConfig);
      expect(parsed.tools?.approval?.eval, `eval for config ${JSON.stringify(runtimeConfig)}`).toBe('deny');
      expect(rendered).not.toContain('{{omp.evalApproval}}');
    }
  });

  it('renders eval: allow only when the knob is explicitly true', () => {
    const { parsed } = renderOmpConfig({ orchestration: { allowUnsafeEval: true } });
    expect(parsed.tools?.approval?.eval).toBe('allow');
  });

  it('fails closed on a corrupt/missing runtime config (deny, never prompt)', () => {
    // loadRuntimeConfig already degrades invalid configs to defaults upstream;
    // the render contract is: anything other than `=== true` resolves `deny`.
    for (const runtimeConfig of [
      null,
      { orchestration: null },
      { orchestration: { allowUnsafeEval: 'yes' } },
      { orchestration: { allowUnsafeEval: 1 } },
    ]) {
      const { parsed } = renderOmpConfig(runtimeConfig);
      const value = parsed.tools?.approval?.eval;
      expect(value, `eval for config ${JSON.stringify(runtimeConfig)}`).toBe('deny');
      expect(value).not.toBe('prompt');
      expect(value).not.toBe('ask');
    }
  });

  it('policy: eval deny is the fail-closed posture — eval payloads bypass bash.patterns', () => {
    // os.remove / shutil.rmtree / subprocess payloads inside eval are NOT
    // covered by the bash.patterns text deny — that residual risk is why the
    // knob exists. Assert the rendered default keeps eval denied and the
    // template comment still names the knob + the residual risk.
    const { parsed } = renderOmpConfig(undefined);
    expect(parsed.tools.approval.eval).toBe('deny');
    const raw = fs.readFileSync(OMP_TEMPLATE, 'utf8');
    expect(raw).toContain('allowUnsafeEval');
    expect(raw.toLowerCase()).toContain('residual risk');
  });
});
