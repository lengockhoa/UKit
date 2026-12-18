// TASK-013 audit: template payload + manifests + docs drift.
// Guards the defects found in this audit:
//   1. docs/AI_HANDOFF/RULES.md (+ template twin) referenced `PLAN.md §7` — §7 does
//      not exist in the enforced 6-section plan format (handoffDocValidator).
//   2. QUICK_START.md told users to `npm install -g @ukit/cli` — that package does
//      not exist on npm (404); the real package is @ngockhoale/ukit.
//   3. pdf-processing-pro SKILL.md frontmatter `name:` did not match its directory
//      name (Agent Skills convention: name == dir, lowercase-hyphen).
//   4. docs/archive/status/STATUS-2026-09-19.md linked to `.omp/...` paths that
//      resolve nowhere from docs/archive/status/ — retargeted to the tracked
//      template_project/.omp/ sources.
//   5. template_project/docs/AI_HANDOFF/PLAN.md seed used `## 1.`–`## 7.` headings
//      while the enforced format is `## §1`–`## §6` (handoff-create/fullstack both
//      say "all 6 sections mandatory") — the seed taught the wrong format.
//   6. handoff-planner.md instructed writing "all 7 sections" incl. a `§7 Global
//      Constraints` that no other contract names — drift vs the 6-section format.
// Plus the standing reference-walk / parse / host-path checks from the task's
// Test Cases table.

import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const abs = (p) => path.join(ROOT, p);
const read = (p) => fs.readFileSync(abs(p), 'utf8');
const exists = (p) => fs.existsSync(abs(p));

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(full));
    else if (e.isFile()) out.push(full);
  }
  return out;
}

const MANIFEST_DIR = abs('manifests');
const manifestFiles = fs.readdirSync(MANIFEST_DIR).filter((f) => f.endsWith('.yaml'));
const parsedManifests = new Map(
  manifestFiles.map((f) => [f, YAML.parse(fs.readFileSync(path.join(MANIFEST_DIR, f), 'utf8'))]),
);

// sourceTemplate roots per manifest (link items resolve against projectRoot and
// are skipped — see src/core/buildPlan.js).
const SOURCE_ROOTS = {
  'platform.full.yaml': 'template_project',
  'platform.user.yaml': 'template_user',
};

// documentation.yaml entries whose `path`/`source_of_truth` legitimately point at
// generated or install-time surfaces absent from a fresh checkout.
const GENERATED_ENTRY_PATHS = new Set([
  'CLAUDE.md', 'AGENTS.md', 'docs/WORKLOG_ARCHIVE.md',
  '.claude/', '.codex/README.md', '.omp/', '.ukit/README.md',
  'docs/project-intelligence/', // created by project-intel.mjs snapshot/export in the owner's project
]);

describe('manifests parse and every referenced path resolves', () => {
  it('every manifests/*.yaml parses to an object', () => {
    for (const [f, doc] of parsedManifests) {
      expect(doc && typeof doc === 'object', `${f} did not parse to an object`).toBe(true);
    }
  });

  it('every item sourceTemplate resolves under its template root; every requires id exists', () => {
    const problems = [];
    for (const [f, doc] of parsedManifests) {
      const items = doc.items || [];
      const ids = new Set(items.map((i) => i.id));
      const root = SOURCE_ROOTS[f] || 'template_project';
      for (const it of items) {
        if (it.sourceTemplate && it.type !== 'link'
            && !exists(path.join(root, it.sourceTemplate))) {
          problems.push(`${f}: ${it.id} sourceTemplate ${it.sourceTemplate} missing under ${root}/`);
        }
        for (const r of it.requires || []) {
          if (!ids.has(r)) problems.push(`${f}: ${it.id} requires unknown id ${r}`);
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('documentation.yaml entry paths resolve (generated/install surfaces allowlisted)', () => {
    const doc = parsedManifests.get('documentation.yaml');
    const problems = [];
    for (const e of doc.entries || []) {
      // local_only entries are owner-local, gitignored files (e.g. UKIT_PROJECT_DESCRIPTION.md):
      // present in the owner's checkout, absent from worktrees/CI — not a broken path.
      if (e.local_only === true) continue;
      for (const key of ['path', 'source_of_truth']) {
        const p = e[key];
        if (p && !exists(p) && !GENERATED_ENTRY_PATHS.has(p)) {
          problems.push(`${e.id}.${key} -> ${p}`);
        }
      }
      for (const v of e.validation || []) {
        const m = String(v).match(/^test:(.+)$/);
        if (m && !exists(m[1])) problems.push(`${e.id} validation test missing: ${m[1]}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('instructionRules marker_in files exist or are the two generated root contracts', () => {
    const doc = parsedManifests.get('instructionRules.yaml');
    const generated = new Set(['CLAUDE.md', 'AGENTS.md']); // gitignored render outputs
    const problems = [];
    for (const r of doc.rules || []) {
      for (const m of r.marker_in || []) {
        if (!exists(m) && !generated.has(m)) problems.push(`${r.id} marker_in -> ${m}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('hostCapabilities + engineConformance evidence paths exist', () => {
    const problems = [];
    const cap = parsedManifests.get('hostCapabilities.yaml');
    for (const [host, caps] of Object.entries(cap.hosts || {})) {
      for (const [c, cell] of Object.entries(caps)) {
        if (cell.evidence && !exists(cell.evidence)) problems.push(`${host}.${c} -> ${cell.evidence}`);
      }
    }
    const eng = parsedManifests.get('engineConformance.yaml');
    const check = (p, where) => { if (p && !exists(p)) problems.push(`${where} -> ${p}`); };
    check(eng.routeParity?.evidence, 'routeParity');
    for (const [cls, body] of Object.entries(eng.classes || {})) {
      for (const [h, cell] of Object.entries(body.hosts || {})) check(cell.evidence, `${cls}.${h}`);
      for (const [mech, mb] of Object.entries(body.mechanisms || {})) {
        for (const [h, cell] of Object.entries(mb.hosts || {})) check(cell.evidence, `${cls}.${mech}.${h}`);
        check(mb.promotionEvidence?.evidenceRef, `${cls}.${mech}.promotionEvidence`);
      }
    }
    expect(problems).toEqual([]);
  });
});

describe('RULES.md §7 defect (FR-004)', () => {
  it('neither RULES.md copy references PLAN.md §7', () => {
    for (const f of ['docs/AI_HANDOFF/RULES.md', 'template_project/docs/AI_HANDOFF/RULES.md']) {
      expect(read(f).includes('PLAN.md §7'), `${f} still references PLAN.md §7`).toBe(false);
    }
  });

  it('the two RULES.md copies stay byte-identical', () => {
    expect(read('docs/AI_HANDOFF/RULES.md')).toBe(read('template_project/docs/AI_HANDOFF/RULES.md'));
  });
});

describe('stale-prose sweep', () => {
  it('no shipped doc instructs installing the non-existent @ukit/cli package', () => {
    // Defect: QUICK_START.md said `npm install -g @ukit/cli` — that package 404s
    // on npm; the real package is @ngockhoale/ukit. Historical mentions (release
    // notes, research docs recording the rename) are allowed — only install
    // instructions are the defect.
    const offenders = [];
    // Sweep only shipped surfaces + in-scope docs. Out of scope per task:
    // docs/AI_HANDOFF/** (orchestrator/Phase-F owned — task files legitimately
    // quote the dead name when describing this fix), docs/{archive,plans,
    // research,pstack,_baseline,AI_REPORT}/** (reference-drift-only scope),
    // docs/{STATUS,WORKLOG}.md (orchestrator-owned), tests/, and gitignored
    // install artifacts (.claude/, .codex/, .omp/, .ukit/, generated
    // AGENTS.md/CLAUDE.md — their template_project sources are swept instead).
    const files = ['bin', 'src', 'scripts', 'template_project', 'template_user', 'manifests']
      .flatMap((d) => walk(abs(d)));
    for (const f of [
      'README.md', 'QUICK_START.md', 'CHANGELOG.md', 'PROJECT_IMPORTANT.md', 'package.json',
      ...fs.readdirSync(abs('docs'), { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.endsWith('.md'))
        .map((e) => `docs/${e.name}`),
    ]) {
      if (f === 'docs/STATUS.md' || f === 'docs/WORKLOG.md') continue;
      if (exists(f)) files.push(abs(f));
    }
    for (const f of files.map((p) => path.relative(ROOT, p))) {
      if (!/\.(md|mjs|js|sh|json|ya?ml)$/.test(f)) continue;
      if (/npm (install|i)( -g| --global)? @ukit\/cli/.test(read(f))) offenders.push(f);
    }
    expect(offenders).toEqual([]);
  });

  it('every SKILL.md frontmatter name matches its directory name', () => {
    const problems = [];
    for (const f of walk(abs('template_project/.claude/skills'))) {
      if (path.basename(f) !== 'SKILL.md') continue;
      const dir = path.basename(path.dirname(f));
      const fm = fs.readFileSync(f, 'utf8').match(/^---\n([\s\S]*?)\n---/);
      const name = fm && fm[1].match(/^name:\s*(.+)$/m);
      if (!name) { problems.push(`${dir}: missing name:`); continue; }
      if (name[1].trim() !== dir) problems.push(`${dir}: name: ${name[1].trim()}`);
    }
    expect(problems).toEqual([]);
  });

  it('relative markdown links inside shipped SKILL.md files resolve', () => {
    const problems = [];
    for (const f of walk(abs('template_project/.claude/skills'))) {
      if (path.basename(f) !== 'SKILL.md') continue;
      const dir = path.dirname(f);
      for (const m of fs.readFileSync(f, 'utf8').matchAll(/\]\(([^)#]+)\)/g)) {
        const link = m[1];
        if (/^(https?|mailto):|^\//.test(link)) continue;
        if (!fs.existsSync(path.join(dir, link))) problems.push(`${path.relative(ROOT, f)} -> ${link}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('markdown links in docs/archive/status resolve', () => {
    const f = abs('docs/archive/status/STATUS-2026-09-19.md');
    const problems = [];
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/\]\(([^)#]+)\)/g)) {
      const link = m[1];
      if (/^(https?|mailto):|^#|^\//.test(link)) continue;
      if (!fs.existsSync(path.resolve(path.dirname(f), link))) problems.push(link);
    }
    expect(problems).toEqual([]);
  });
});

describe('handoff plan-format drift', () => {
  it('template PLAN.md seed uses the enforced ## §1..## §6 headings', () => {
    const seed = read('template_project/docs/AI_HANDOFF/PLAN.md');
    const problems = [];
    for (const tok of ['§1', '§2', '§3', '§4', '§5', '§6']) {
      if (!new RegExp(`^## ${tok}(?!\\d)`, 'm').test(seed)) problems.push(`missing "## ${tok}"`);
    }
    expect(problems).toEqual([]);
  });

  it('handoff-planner agent does not instruct a §7 section', () => {
    const agent = read('template_project/.claude/agents/handoff-planner.md');
    expect(/§7/.test(agent), 'handoff-planner.md still instructs a §7 section').toBe(false);
  });
});

describe('shipped configs parse and carry no host-specific paths', () => {
  const JSON_FILES = [
    'template_project/.claude/settings.json',
    'template_project/ukit/storage/config.json',
    'template_project/ukit/storage/cache/compact-history.json',
    'template_project/ukit/storage/cache/compact-pressure.json',
    'template_project/ukit/storage/cache/output-history.json',
    'template_project/ukit/storage/cache/prompt-cache.json',
    'template_project/ukit/storage/memory/user.json',
    'template_user/storage/config.json',
    'template_project/adapter-presets/claude/settings.local.json',
    'template_project/adapter-presets/codex/settings.local.json',
  ];
  const YAML_FILES = ['template_project/.omp/config.yml'];

  it('all shipped JSON parses', () => {
    const bad = [];
    for (const f of JSON_FILES) {
      try { JSON.parse(read(f)); } catch (e) { bad.push(`${f}: ${e.message}`); }
    }
    expect(bad).toEqual([]);
  });

  it('all shipped YAML parses', () => {
    const bad = [];
    for (const f of YAML_FILES) {
      try { YAML.parse(read(f)); } catch (e) { bad.push(`${f}: ${e.message}`); }
    }
    expect(bad).toEqual([]);
  });

  it('no absolute dev-machine paths in shipped configs', () => {
    const bad = [];
    for (const f of [...JSON_FILES, ...YAML_FILES]) {
      const text = read(f);
      if (/\/Users\/|\/Volumes\/|[A-Z]:\\(?:Users|home)/.test(text)) bad.push(f);
    }
    expect(bad).toEqual([]);
  });
});
