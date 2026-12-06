import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);
const GUIDE_PATH = 'docs/pstack/UNIC_DECISION_GUIDE.md';

function readGuide() {
  return fs.readFileSync(abs(GUIDE_PATH), 'utf8');
}

// Extract the full parameter list of `export function <name>(...)` from source
// using a balanced-paren scan (params contain `() =>` defaults, so a naive
// [^)]* regex truncates early). Returns the signature with whitespace
// collapsed so the guide may reformat line breaks freely.
function exportedSignature(source, name) {
  const marker = `export function ${name}(`;
  const start = source.indexOf(marker);
  if (start === -1) return null;
  let depth = 0;
  let i = start + marker.length - 1; // at the opening paren
  for (; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  return `${name}${source.slice(start + marker.length - 1, i + 1)}`.replace(/\s+/g, ' ');
}

const collapse = (s) => s.replace(/\s+/g, ' ');

describe('unicDecisionGuide — existence and identity (TASK-001)', () => {
  it('guide exists at docs/pstack/UNIC_DECISION_GUIDE.md', () => {
    expect(fs.existsSync(abs(GUIDE_PATH))).toBe(true);
  });

  it('states the owner direction: LLM-based decision service (Luna via gateway); Lava/JEV is historical', () => {
    const guide = readGuide();
    expect(guide).toMatch(/LLM-based typed-decision service/i);
    expect(guide).toMatch(/Luna/);
    expect(guide).toMatch(/Historical:[^\n]*Lava\/JEV/);
    expect(guide).not.toMatch(/It is not an LLM\./);
  });

  it('links the spec and the client implementation', () => {
    const guide = readGuide();
    expect(guide).toContain('docs/pstack/UNIC_DECISION_SPEC.md');
    expect(guide).toContain('src/decision/client.js');
  });
});

describe('unicDecisionGuide — real exported signatures (test case 1)', () => {
  const sources = {
    'src/decision/client.js': ['createDecisionClient'],
    // v4: protocol.js / resolveCheckpoint are re-exports; the single source is the shipped .mjs.
    'template_project/.claude/ukit/index/unic-decision.mjs': ['resolveCheckpoint', 'encodeBatch', 'parseBatchResponse', 'classifyLanguage'],
    'src/decision/preflight.js': ['buildPreflightBatch'],
  };

  for (const [file, names] of Object.entries(sources)) {
    const src = fs.readFileSync(abs(file), 'utf8');
    for (const name of names) {
      it(`quotes ${name} with a signature matching ${file}`, () => {
        const sig = exportedSignature(src, name);
        expect(sig, `${name} not exported from ${file}`).not.toBeNull();
        expect(collapse(readGuide())).toContain(sig);
      });
    }
  }
});

describe('unicDecisionGuide — checkpoints (test case 2)', () => {
  it.each([
    'unic-decision/laya-multilingual',
    'unic-decision/laya',
    'unic-decision/auto',
  ])('documents checkpoint %s', (checkpoint) => {
    expect(readGuide()).toContain(checkpoint);
  });
});

describe('unicDecisionGuide — no literal secrets (test case 3)', () => {
  it('contains no sk- style API key', () => {
    expect(readGuide()).not.toMatch(/sk-[A-Za-z0-9]{8,}/);
  });

  it('contains no literal Bearer token — env indirection only', () => {
    // Allowed: `Bearer $ANTHROPIC_AUTH_TOKEN`, `Bearer ${...}`, or the bare
    // env var names. Anything else after `Bearer ` is a literal token.
    expect(readGuide()).not.toMatch(
      /Bearer\s+(?!ANTHROPIC_AUTH_TOKEN\b|ANTHROPIC_API_KEY\b)[A-Za-z0-9][A-Za-z0-9._-]{3,}/,
    );
  });

  it('mentions the auth env indirection names', () => {
    const guide = readGuide();
    expect(guide).toContain('ANTHROPIC_AUTH_TOKEN');
    expect(guide).toContain('ANTHROPIC_API_KEY');
  });
});

describe('unicDecisionGuide — usage examples and bindings', () => {
  it('has a curl usage example', () => {
    expect(readGuide()).toMatch(/```bash[\s\S]*?curl[\s\S]*?```/);
  });

  it('has a Node usage example', () => {
    expect(readGuide()).toMatch(/```(?:js|javascript)[\s\S]*?```/);
  });

  it('covers cross-engine binding (omp modelRoles + Claude Code)', () => {
    const guide = readGuide();
    expect(guide).toContain('modelRoles');
    expect(guide).toMatch(/Claude Code/);
  });
});
