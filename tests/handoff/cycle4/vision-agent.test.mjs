/**
 * vision-agent.test.mjs
 * Tests for TASK-004: ukit-vision-analyst subagent — the only lane allowed to
 * interpret images, pinned to model: unic-vision.
 * Plain Node script (node:assert/strict), NOT a vitest spec — vitest.config.js
 * excludes the tests/handoff directory glob. Prints "vision-agent OK" on success.
 */

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '../../..');

const templatePath = join(repoRoot, 'template_project/.claude/agents/ukit-vision-analyst.md');
const livePath = join(repoRoot, '.claude/agents/ukit-vision-analyst.md');
const agentsDir = join(repoRoot, 'template_project/.claude/agents');

const templateRaw = readFileSync(templatePath, 'utf8');
const liveRaw = readFileSync(livePath, 'utf8');

// Split frontmatter (between the first two `---` lines) from body.
function splitFrontmatter(raw) {
  const lines = raw.split('\n');
  assert.equal(lines[0].trim(), '---', 'frontmatter must open with ---');
  let closeIdx = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === '---') {
      closeIdx = i;
      break;
    }
  }
  assert.ok(closeIdx > 0, 'frontmatter must close with ---');
  const fmLines = lines.slice(1, closeIdx);
  const body = lines.slice(closeIdx + 1).join('\n');
  const fm = {};
  for (const line of fmLines) {
    if (!line.trim()) continue;
    const idx = line.indexOf(':');
    assert.ok(idx > 0, `frontmatter line must be key: value, got: ${JSON.stringify(line)}`);
    const key = line.slice(0, idx).trim();
    const value = line.slice(idx + 1).trim();
    fm[key] = value;
  }
  return { fm, body };
}

// --- Test 1: frontmatter is well-formed ---
const { fm, body } = splitFrontmatter(templateRaw);
console.log('vision-agent test 1: frontmatter is well-formed - PASS');

// --- Test 2: name and model correct ---
assert.equal(fm.name, 'ukit-vision-analyst', 'name must be ukit-vision-analyst');
assert.ok(fm.model, 'model key must exist');
const modelValueNoComment = fm.model.split('#')[0].trim();
assert.equal(modelValueNoComment, 'unic-vision', 'model value (ignoring trailing comment) must be exactly unic-vision');
console.log('vision-agent test 2: name and model correct - PASS');

// --- Test 3: tools list correct ---
assert.ok(fm.tools, 'tools key must exist');
assert.ok(fm.tools.includes('Read'), 'tools must contain Read');
assert.ok(fm.tools.includes('Glob'), 'tools must contain Glob');
assert.ok(fm.tools.includes('Bash'), 'tools must contain Bash');
assert.ok(!fm.tools.includes('Edit'), 'tools must NOT contain Edit');
assert.ok(!fm.tools.includes('Write'), 'tools must NOT contain Write');
console.log('vision-agent test 3: tools list correct - PASS');

// --- Test 4: body encodes the extract-then-Read protocol ---
assert.ok(body.includes('extract-image.mjs'), 'body must mention extract-image.mjs');
assert.ok(body.includes('--json'), 'body must mention --json');
assert.ok(body.includes('.ukit/storage/cache/vision'), 'body must mention .ukit/storage/cache/vision');
console.log('vision-agent test 4: body encodes the extract-then-Read protocol - PASS');

// --- Test 5: body specifies the analyzed receipt contract ---
assert.ok(body.includes('analyzed-'), 'body must mention analyzed-');
assert.ok(body.includes('sha'), 'body must mention sha field');
assert.ok(body.includes('model'), 'body must mention model field');
assert.ok(body.includes('observations'), 'body must mention observations field');
assert.ok(body.includes('textContent'), 'body must mention textContent field');
console.log('vision-agent test 5: body specifies the analyzed receipt contract - PASS');

// --- Test 6: body defines the fact/inference-separated STATUS block ---
assert.ok(body.includes('STATUS:'), 'body must contain STATUS:');
assert.ok(body.includes('NO_IMAGE'), 'body must contain NO_IMAGE');
assert.ok(body.includes('WRONG_MODEL'), 'body must contain WRONG_MODEL');
for (const field of ['OBSERVATIONS:', 'TEXT_CONTENT:', 'INFERENCES:', 'RELEVANT_TO_TASK:', 'UNCERTAIN:']) {
  assert.ok(body.includes(field), `body must contain ${field}`);
}
assert.ok(!body.includes('DESCRIPTION:'), 'legacy DESCRIPTION field must not collapse facts and inference together');
console.log('vision-agent test 6: body defines the STATUS block - PASS');

// --- Test 7: refusal branch documented ---
assert.ok(
  /vision-capable/i.test(body) && /WRONG_MODEL/.test(body) && /(?:refus\w*|stop immediately)/i.test(body),
  'body must instruct refusing/stopping with WRONG_MODEL when not on a vision-capable model'
);
assert.ok(/never guess/i.test(body) || /rather than guess/i.test(body), 'body must forbid guessing at image contents');
console.log('vision-agent test 7: refusal branch documented - PASS');

// --- Test 8: no-image branch documented ---
assert.ok(/NO_IMAGE/.test(body), 'body must contain NO_IMAGE');
assert.ok(/invent/i.test(body), 'body must instruct not inventing content');
console.log('vision-agent test 8: no-image branch documented - PASS');

// --- Test 9: body forbids recomputing sha ---
assert.ok(
  /sha/.test(body) && /sessionId/.test(body) && /extractor/i.test(body),
  'body must state sha/sessionId come from the extractor output'
);
assert.ok(/never recomputed/i.test(body) || /not.*recomputed/i.test(body) || /rather than.*recomput/i.test(body),
  'body must explicitly forbid recomputing sha/sessionId by hand'
);
console.log('vision-agent test 9: body forbids recomputing sha - PASS');

// --- Test 10: unic-vision is unique to this agent ---
const agentFiles = readdirSync(agentsDir).filter((f) => f.endsWith('.md'));
const filesDeclaringUnicVision = agentFiles.filter((f) => readFileSync(join(agentsDir, f), 'utf8').includes('unic-vision'));
assert.deepEqual(filesDeclaringUnicVision, ['ukit-vision-analyst.md'], 'exactly one agent file must declare unic-vision');
console.log('vision-agent test 10: unic-vision is unique to this agent - PASS');

// --- Test 11: 5 pre-existing agents untouched ---
const expectedPreexisting = {
  'bug-debugger.md': /^model:\s*(sonnet)\s*#\s*unic-code\s*$/m,
  'code-reviewer.md': /^model:\s*(opus)\s*#\s*unic-smart\s*$/m,
  'feature-implementer.md': /^model:\s*(sonnet)\s*#\s*unic-code\s*$/m,
  'handoff-planner.md': /^model:\s*(opus)\s*#\s*unic-smart\s*$/m,
  'ukit-small-task-maintainer.md': /^model:\s*(haiku)\s*#\s*unic-lite\s*$/m,
};
for (const [file, modelPattern] of Object.entries(expectedPreexisting)) {
  const filePath = join(agentsDir, file);
  const raw = readFileSync(filePath, 'utf8');
  assert.ok(modelPattern.test(raw), `${file} model: line must still resolve to its expected haiku/sonnet/opus tier`);
}
console.log('vision-agent test 11: 5 pre-existing agents untouched - PASS');

// --- Test 12: mirror parity ---
assert.equal(templateRaw, liveRaw, 'template_project/.claude/agents/ukit-vision-analyst.md and .claude/agents/ukit-vision-analyst.md must be byte-identical');
console.log('vision-agent test 12: mirror parity - PASS');

// --- Test 13: omp template must decide by probe, never refuse by name ---
// Field evidence (2026-08/09, AI-Gateway/VSDB sessions): analysts running on
// glm-5-turbo / lite lanes refused by NAME without ever probing ("Per the
// vision lane enforcement rules, I must refuse to open, describe…"), leaving
// images unread even when the backend could have seen them. Both agent
// templates must therefore bind refusal to the Read probe result only.
const ompTemplatePath = join(repoRoot, 'template_project/.omp/agents/ukit-vision-analyst.md');
const ompRaw = readFileSync(ompTemplatePath, 'utf8');
assert.match(ompRaw, /probe/i, 'omp analyst template must frame the first image read as the capability probe');
assert.match(ompRaw, /never by the lane's name/i, 'omp analyst template must forbid refusing by lane name');
assert.match(ompRaw, /if you can see it, you are vision-capable right now/i, 'omp analyst template must keep the lane open when the probe shows the image');
assert.doesNotMatch(ompRaw, /must \*\*refuse\*\*[\s\S]{0,80}Do not open/i, 'omp analyst template must not mandate refuse-before-probing');
console.log('vision-agent test 13: omp analyst decides by probe, not by name - PASS');

console.log('vision-agent OK');
