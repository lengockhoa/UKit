import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

import { renderTemplateString } from '../../src/render/renderTemplate.js';
import { loadShippedCompactBudget } from '../../src/core/compact/contextBudget.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);

const configPath = abs('template_project/.omp/config.yml');
const rulesPath = abs('template_project/.omp/RULES.md');
const agentsPath = abs('template_project/.omp/AGENTS.md');
const rootAgentsPath = abs('template_project/AGENTS.md');
const agentsDir = abs('template_project/.omp/agents');
const activeConfigJsonPath = abs('.ukit/storage/config.json');

function readText(p) {
  return fs.readFileSync(p, 'utf8');
}

// The template's `{{compact.autoCompactWindow}}` value parses to the YAML lib as a nested flow
// mapping — the inner map becomes a KEY, and every raw parse emits the process warning
// "Keys with collection values will be stringified". Rendering first keeps raw parses
// warning-free; the rendered value itself stays asserted in case 9.
function parseConfig() {
  const budget = loadShippedCompactBudget();
  const rendered = renderTemplateString(readText(configPath), {
    compact: { autoCompactWindow: String(budget.autoCompactWindow) },
  });
  return YAML.parse(rendered);
}

function hasSharedSubstring(shorter, longer, len) {
  if (shorter.length < len) return false;
  for (let i = 0; i + len <= shorter.length; i++) {
    if (longer.includes(shorter.slice(i, i + len))) return true;
  }
  return false;
}

describe('omp context layer', () => {
  it('1. config.yml parses and defines the native model roles plus compat aliases', () => {
    const config = parseConfig();
    expect(config.modelRoles).toBeTruthy();
    expect(Object.keys(config.modelRoles).sort()).toEqual(
      ['code', 'decision', 'default', 'lite', 'slow', 'smart', 'smol', 'vision'].sort(),
    );
    // omp native roles — what agent frontmatter actually binds.
    expect(config.modelRoles.smol).toBe('unic-lite');
    expect(config.modelRoles.default).toBe('unic-code');
    expect(config.modelRoles.slow).toBe('unic-smart');
    expect(config.modelRoles.vision).toBe('unic-vision');
    // `decision` is a capability lane like `vision`, not a cost tier (UD-FR02).
    expect(config.modelRoles.decision).toBe('unic-decision');
    // Back-compat aliases resolve to the same unic-* labels.
    expect(config.modelRoles.lite).toBe('unic-lite');
    expect(config.modelRoles.code).toBe('unic-code');
    expect(config.modelRoles.smart).toBe('unic-smart');
  });

  it('2. RULES.md carries the four sticky rules', () => {
    const text = readText(rulesPath);
    expect(text).toContain('Execution Contract');
    expect(text).toMatch(/never say ["']?done["']?[\s\S]{0,200}read-only/i);
    expect(text).toContain('query-index.mjs');
    expect(text).toContain('Safe Patch');
  });

  it('RULES.md carries the no-silent-stop rule', () => {
    const text = readText(rulesPath);
    expect(text).toMatch(/never end a turn silently/i);
    expect(text).toContain('unfinished');
  });

  it('RULES.md stays inside its per-turn budget', () => {
    const text = readText(rulesPath);
    expect(text.split('\n').length).toBeLessThan(80);
  });

  it('RULES.md headings stay uniquely and sequentially numbered', () => {
    const text = readText(rulesPath);
    const numbers = [...text.matchAll(/^## (\d+)\./gm)].map((m) => Number(m[1]));
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('the maintainer note stays last', () => {
    const text = readText(rulesPath);
    const newRuleIndex = text.indexOf('## 8.');
    const maintainerNoteIndex = text.indexOf('Maintainer note, not a per-turn rule');
    expect(newRuleIndex).toBeGreaterThan(-1);
    expect(maintainerNoteIndex).toBeGreaterThan(newRuleIndex);
  });

  it('3. .omp/AGENTS.md imports rather than duplicates root AGENTS.md', () => {
    const text = readText(agentsPath);
    expect(text).toContain('@../AGENTS.md');
    const lineCount = text.split('\n').length;
    expect(lineCount).toBeLessThan(40);
    const rootText = readText(rootAgentsPath);
    const shorter = text.length <= rootText.length ? text : rootText;
    const longer = text.length <= rootText.length ? rootText : text;
    expect(hasSharedSubstring(shorter, longer, 200)).toBe(false);
  });

  it('4. eval has an explicit approval entry', () => {
    const config = parseConfig();
    expect(config.tools?.approval?.eval).toBeTruthy();
    // TASK-001 probe (omp 18.2.6): `omp config list` ships tools.approval.eval:"allow"
    // in its own default record — `allow` is an accepted value and the least-prompting
    // one. eval stays gated by the TASK-004 bridge's Bash chain. TASK-003: the
    // template row carries the {{omp.evalApproval}} render token (resolves to
    // allow|deny via orchestration.allowUnsafeEval; render asserted in c38EvalGate).
    // C38: 'prompt' removed — eval may never fall back to an interactive ask.
    expect(['allow', 'deny', '{{omp.evalApproval}}']).toContain(config.tools.approval.eval);
  });

  it('5. every deny pattern precedes the catch-all allow', () => {
    const config = parseConfig();
    const patterns = config.bash.patterns;
    const catchAllIndex = patterns.findIndex((p) => p.match === '*' && p.approval === 'allow');
    expect(catchAllIndex).toBeGreaterThan(-1);
    const denyIndexes = patterns
      .map((p, i) => ({ i, approval: p.approval }))
      .filter((p) => p.approval === 'deny' || p.approval === 'prompt')
      .map((p) => p.i);
    expect(denyIndexes.length).toBeGreaterThan(0);
    for (const i of denyIndexes) {
      expect(i).toBeLessThan(catchAllIndex);
    }
  });

  describe('6. cross-file alias contract', () => {
    it('config roles cover every role referenced by the ported agents', () => {
      const config = parseConfig();
      const roleKeys = Object.keys(config.modelRoles);
      const files = fs.readdirSync(agentsDir).filter((f) => f.endsWith('.md'));
      expect(files.length).toBeGreaterThan(0);
      const referencedRoles = new Set();
      for (const file of files) {
        const text = readText(path.join(agentsDir, file));
        const matches = text.match(/@(smol|default|slow|vision|lite|code|smart)/g) || [];
        for (const m of matches) referencedRoles.add(m.slice(1));
      }
      // Non-vacuous: the renamed frontmatter must actually reference at least one role,
      // or this check would silently pass on an empty set.
      expect(referencedRoles.size).toBeGreaterThan(0);
      for (const role of referencedRoles) {
        expect(roleKeys).toContain(role);
      }
    });
  });

  it('7. vision role is not inserted into the tier order', () => {
    const config = parseConfig();
    expect(config.modelRoles.vision).toBe('unic-vision');
    const escalationSequenceRe = /lite\s*(→|->|,)\s*code\s*(→|->|,)\s*smart\s*(→|->|,)\s*vision/i;
    expect(escalationSequenceRe.test(readText(configPath))).toBe(false);
    expect(escalationSequenceRe.test(readText(rulesPath))).toBe(false);
  });

  it('8. omp memory backend is explicitly off', () => {
    const text = readText(configPath);
    const config = parseConfig();
    const v = config.memory?.backend;
    expect(String(v) === 'off' || v === false).toBe(true);
    expect(/D12|\.ukit\/storage\/memory/.test(text)).toBe(true);
  });

  // Cases 9 and 10 were written when the compact key was a plan-time guess
  // (`compact.autoCompactWindow`) and omp was not installed on any machine that could settle it.
  // Case 10 therefore guarded the guess with a TODO(verify) marker rather than the value. On
  // 2026-08-22 omp v17.4.2 was inspected directly: the real key is `compaction.thresholdTokens`
  // ("Fixed token limit for context maintenance; overrides percentage if set"), and
  // `omp config get compact.autoCompactWindow` answers "Unknown setting" — the guessed key was
  // inert, so auto-compact never moved off omp's own default. Both cases are re-anchored to the
  // verified key; case 10 keeps its shape but now asserts the resolution instead of the marker,
  // so a silent regression back to an unrecognised key still fails here.
  // The value is a {{compact.autoCompactWindow}} placeholder in the template — omp and Claude
  // Code both render it from compact.hardCapTokens — so this has to assert on the rendered
  // config, the way an installed project sees it.
  it('9. auto-compact window is strictly below the hard cap', () => {
    const budget = loadShippedCompactBudget();
    const rendered = renderTemplateString(readText(configPath), {
      compact: { autoCompactWindow: String(budget.autoCompactWindow) },
      omp: { compactionThresholdTokens: String(Math.min(90000, budget.autoCompactWindow)) },
    });
    const config = YAML.parse(rendered);
    const activeConfig = JSON.parse(readText(activeConfigJsonPath));
    const hardCapTokens = activeConfig.compact.hardCapTokens;
    const autoCompactWindow = config.compaction?.thresholdTokens;
    expect(typeof autoCompactWindow).toBe('number');
    expect(typeof hardCapTokens).toBe('number');
    expect(autoCompactWindow).toBeLessThan(hardCapTokens);
  });

  it('10. the compact key is the verified omp one, with its provenance recorded', () => {
    const text = readText(configPath);
    const lines = text.split('\n');
    const keyLineIndex = lines.findIndex((l) => /thresholdTokens\s*:/.test(l));
    expect(keyLineIndex, 'config should set compaction.thresholdTokens').toBeGreaterThan(-1);

    // The retired guess must not come back, in either the key or a stale comment claiming it works.
    expect(text).not.toMatch(/^\s*autoCompactWindow\s*:/m);

    const windowStart = Math.max(0, keyLineIndex - 14);
    const windowEnd = Math.min(lines.length, keyLineIndex + 7);
    const windowText = lines.slice(windowStart, windowEnd).join('\n');
    expect(windowText, 'the key should carry the omp version it was verified against').toMatch(
      /VERIFIED against omp v\d+\.\d+\.\d+/,
    );
    expect(windowText).not.toContain('TODO(verify)');
    expect(/context-hardcap-gate|hardCapGraceCalls|hardCapTokens/.test(windowText)).toBe(true);
  });

  it('11. modelRoles ships UNIC names, never vendor names', () => {
    const config = parseConfig();
    const values = Object.values(config.modelRoles);
    for (const v of values) {
      expect(v).toMatch(/^unic-(lite|code|smart|vision|decision)$/);
    }
    const vendorNames = ['sonnet', 'opus', 'haiku', 'claude-sonnet-5', 'claude-opus-5', 'claude-haiku-4-5'];
    for (const vendor of vendorNames) {
      expect(values).not.toContain(vendor);
    }
    expect(config.modelRoles.vision).toBe('unic-vision');
  });

  it('12. non-UNIC values match orchestration.modelTiers, not invented ones', () => {
    const text = readText(configPath);
    // Model names must stay literal. compaction.thresholdTokens is the one deliberate
    // placeholder (case 9), so the guard is scoped to the modelRoles block instead of the
    // whole file.
    expect(text.slice(text.indexOf('modelRoles:')).split('\n\n')[0]).not.toContain('{{');
    const activeConfig = JSON.parse(readText(activeConfigJsonPath));
    const tiers = activeConfig.orchestration.modelTiers;
    const allowed = new Set([
      ...Object.values(tiers).map((t) => t.claudeModel),
      tiers.vision.fallbackModel,
    ]);
    const matches = (text.match(/claude-[a-z0-9.-]+/gi) || []).map((m) => m.replace(/[.,;:]+$/, ''));
    expect(matches.length).toBeGreaterThan(0);
    for (const m of matches) {
      expect(allowed.has(m)).toBe(true);
    }
  });
});
