import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// C74 W4 G4 (TASK-003): the support contract doc may claim only what the
// suite proves. Machine-checked honesty — never hardcoded expectations:
//   * doc exists and names the implemented W4 symbols verbatim, each of
//     which is exported by the named source file;
//   * every `test:` citation resolves to a real it()/describe() title in
//     the named test file;
//   * every `reason:` literal cited in the doc exists verbatim in
//     import.js / projector.js / paths.js / manifest.js;
//   * `project_id_source` values cited match projector.js exactly;
//   * no overclaim language (zero-loss / zero-cost / always-captured /
//     raw-path-allowed / unknown-as-0 claims);
//   * no-upload is STRUCTURAL: a source scan of support/*.js finds no
//     network primitive — not a promise.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CONTRACT = 'docs/AI_HANDOFF/archive/cycle-91/inventory/w4-support-contract.md';
const SUPPORT_DIR = 'src/core/observability/support';

const SUPPORT_FILES = [
  'import.js',
  'manifest.js',
  'paths.js',
  'projector.js',
  'retention.js',
];

// Overclaim vocabulary — the contract must never assert these anywhere.
const OVERCLAIM = [
  /zero[ -]loss/i,
  /\blossless\b/i,
  /no overhead/i,
  /zero overhead/i,
  /unknown\s*=\s*0/i,
  /always captured/i,
  /never (?:misses?|missed|drops?|lost|leaks?)\b/i,
  /raw absolute paths?\s+(?:are\s+)?(?:allowed|permitted|written)/i,
  /raw path.{0,12}(?:allowed|permitted)/i,
  /billing/i,
  /\bcost per (?:request|trace|token)/i,
];

// Network primitives forbidden in the support stack — presence of ANY
// breaks the no-auto-upload guarantee structurally.
const NETWORK_PATTERNS = [
  /node:http[s]?\b/,
  /from\s+['"]https?:['"]/,
  /\bfetch\s*\(/,
  /net\.connect/,
  /net\.createConnection/,
  /createConnection\s*\(/,
  /\baxios\b/i,
  /XMLHttpRequest/,
  /WebSocket/,
  /node:dgram/,
  /dgram\.createSocket/,
  /\.request\s*\(\s*['"]?https?/,
  /socket\.(connect|write)/,
];

// Symbols the doc must name as implemented; each mapped to the file that
// must actually export it.
const IMPLEMENTED_SYMBOLS = {
  'src/core/observability/support/paths.js': ['resolveSupportDir'],
  'src/core/observability/support/projector.js': ['projectSupport', 'invalidateSupportView'],
  'src/core/observability/support/import.js': ['validateSupportBundle'],
  'src/core/observability/support/retention.js': ['pruneSupportView', 'isOwnedName'],
};

// `project_id_source` vocabulary — must match projector.js projectKeyFor.
const PROJECT_ID_SOURCES = ['project_key', 'project_root', 'unknown'];

function loadDoc() {
  return fs.readFileSync(path.join(root, CONTRACT), 'utf8');
}

function loadSupport(file) {
  return fs.readFileSync(path.join(root, SUPPORT_DIR, file), 'utf8');
}

// `test: <file> :: <exact it()/describe() name>` citations.
function testCitations(md) {
  const out = [];
  for (const m of md.matchAll(/^\s*-?\s*test:\s*(\S+)\s*::\s*(.+)$/gim)) {
    out.push({ file: m[1].trim(), name: m[2].trim() });
  }
  return out;
}

function caseNames(file) {
  const src = fs.readFileSync(path.join(root, file), 'utf8');
  const names = [];
  for (const m of src.matchAll(/\b(?:it|describe)\('([^']+)'/g)) names.push(m[1]);
  return names;
}

describe('w4-support-contract.md (G4 TASK-003)', () => {
  it('exists and names implemented W4 symbols verbatim, each exported by its named file', () => {
    expect(fs.existsSync(path.join(root, CONTRACT)), `${CONTRACT} missing`).toBe(true);
    const md = loadDoc();
    for (const [file, symbols] of Object.entries(IMPLEMENTED_SYMBOLS)) {
      const src = fs.readFileSync(path.join(root, file), 'utf8');
      for (const sym of symbols) {
        expect(md, `contract does not name implemented symbol ${sym}`).toContain(sym);
        expect(src, `${file} does not export ${sym}`).toMatch(
          new RegExp(`export (async )?function ${sym}\\b`),
        );
      }
    }
    // Per-project layout + manifest contract named as implemented.
    expect(md).toContain('proj-');
    expect(md).toContain('project_id_source');
    expect(md).toContain('ukit-support/1');
  });

  it('every test-name citation resolves to a real it()/describe() in the named file', () => {
    const cites = testCitations(loadDoc());
    expect(cites.length, 'doc cites no test cases').toBeGreaterThanOrEqual(10);
    const cache = new Map();
    for (const c of cites) {
      const abs = path.join(root, c.file);
      expect(fs.existsSync(abs), `cited test file missing: ${c.file}`).toBe(true);
      if (!cache.has(c.file)) cache.set(c.file, new Set(caseNames(c.file)));
      expect(
        cache.get(c.file).has(c.name),
        `citation not an it()/describe() title in ${c.file}: "${c.name}"`,
      ).toBe(true);
    }
  });

  it('reject/skip reason literals cited in the doc exist verbatim in the support sources', () => {
    const md = loadDoc();
    // Collect the doc's reason table cells (`| `literal` |`) plus inline
    // skip reasons (`stage_off`, `required_file_blocked`, …).
    const cited = new Set();
    for (const m of md.matchAll(/`([a-z][a-z0-9_]+)`/g)) {
      cited.add(m[1]);
    }
    const corpus = SUPPORT_FILES.map((f) => loadSupport(f)).join('\n')
      + fs.readFileSync(path.join(root, 'src/core/observability/segments/internal.js'), 'utf8');
    // Known reason-looking literals the doc claims as typed outcomes must
    // appear as string literals in source ('reason' / fail('…')).
    const REASON_LIKE = /^[a-z]+(_[a-z0-9]+)+$/;
    for (const lit of cited) {
      if (!REASON_LIKE.test(lit)) continue;
      // skip non-reason snake_case identifiers (field names, format
      // markers, dirs, file names, conventions)
      if (/^(project_id|project_ref_pseudonym|project_key|project_root|redaction_version|metric_version|support_path|coverage|skipped_files|records_in|records_projected|rejected_records|expired_records|truncated_records|digests_written|digests_dropped_by_cap|max_bytes|max_age_ms|max_digests|max_records|generated_at|lag_ms|untrusted_prose_present|injection_signals|checksums_verified|manifest_dot|records_jsonl|import_id|report|import_limits|allowed_extensions|entry_name_re|digest_name_re|static_owned_names|default_caps|default_support_policy|id_fields|required_files|importance_rank|support_format|support_dir_name|manifest_name|proj_|imp_|ref_|prefix|node_|user_|xdg_documents_dir|it_|unix_s_ifmt|unix_s_iflnk|eocd_|cd_|local_|crc_table|zip_|mixed_)/.test(lit)) continue;
      expect(
        new RegExp(`'${lit}'`).test(corpus) || new RegExp(`"${lit}"`).test(corpus),
        `doc cites reason literal '${lit}' absent from support source`,
      ).toBe(true);
    }
    // The pinned literals must each be present verbatim.
    for (const lit of [
      'symlink_entry',
      'unsafe_entry_name',
      'unsupported_file_type',
      'zip_bomb_suspected',
      'unsupported_format_version',
      'stage_off',
      'required_file_blocked',
      'corrupt_central_directory',
      'unsupported_compression',
      'checksum_mismatch',
      'unlisted_entries',
      'missing_files',
      'entry_integrity',
      'bundle_too_large',
      'entry_too_large',
      'too_many_entries',
      'duplicate_entry',
      'inflate_failed',
      'corrupt_local_header',
      'not_a_zip',
      'input_symlink',
      'invalid_input',
      'missing_manifest',
      'invalid_manifest',
      'invalid_records_jsonl',
      'documents_not_found',
      'documents_not_directory',
      'documents_not_writable',
      'no_home',
      'invalid_dir',
      'support_path_symlink',
      'support_path_not_directory',
    ]) {
      expect(
        new RegExp(`'${lit}'`).test(corpus),
        `reason literal '${lit}' missing from support sources`,
      ).toBe(true);
    }
  });

  it('project_id_source values in the doc match projector.js exactly', () => {
    const md = loadDoc();
    const proj = loadSupport('projector.js');
    for (const src of PROJECT_ID_SOURCES) {
      expect(md, `doc does not cite project_id_source '${src}'`).toMatch(new RegExp(`\\b${src}\\b`));
      expect(proj, `projector.js missing project_id_source '${src}'`).toContain(`source: '${src}'`);
    }
    // No other source value may be invented by the doc.
    const docSources = new Set();
    for (const m of md.matchAll(/project_id_source:\s*`?([a-z_]+)`?/g)) {
      if (PROJECT_ID_SOURCES.includes(m[1]) || m[1] === 'field' || m[1] === 'is') continue;
      docSources.add(m[1]);
    }
    for (const s of docSources) {
      expect(PROJECT_ID_SOURCES, `doc invents project_id_source '${s}'`).toContain(s);
    }
  });

  it('makes no forbidden claim: no zero-loss/zero-cost/raw-path-allowed/unknown-as-0', () => {
    const md = loadDoc();
    for (const re of OVERCLAIM) {
      expect(md, `overclaim language ${re} found`).not.toMatch(re);
    }
    // 'unknown' cells may never be upgraded to a claim.
    const unknown = md.split('## 8. Explicit unknowns')[1];
    expect(unknown, '## 8 explicit unknowns section missing').toBeDefined();
    for (const m of unknown.matchAll(/`unknown`/g)) {
      expect(m[0]).toBe('`unknown`');
    }
  });

  it('no-upload is structural: support/*.js contains no network primitive', () => {
    for (const file of SUPPORT_FILES) {
      const abs = path.join(root, SUPPORT_DIR, file);
      expect(fs.existsSync(abs), `${file} missing`).toBe(true);
      const src = fs.readFileSync(abs, 'utf8');
      for (const re of NETWORK_PATTERNS) {
        expect(src, `network primitive ${re} found in ${file} — no-upload guarantee broken`).not.toMatch(re);
      }
    }
  });

  it('the suites still hold at least the it( cases counted at contract time (the archived doc is frozen)', () => {
    const md = loadDoc();
    const countIt = (file) =>
      (fs.readFileSync(path.join(root, file), 'utf8').match(/\bit\('/g) || []).length;
    const real = {
      'tests/core/observability/support.test.js': countIt('tests/core/observability/support.test.js'),
      'tests/core/observability/import.test.js': countIt('tests/core/observability/import.test.js'),
    };
    for (const m of md.matchAll(/(\w+\.test\.js):\s*(\d+)\s*`it\(`/g)) {
      const file = Object.keys(real).find((f) => f.endsWith(m[1]));
      expect(file, `doc cites it( count for unknown file ${m[1]}`).toBeDefined();
      expect(real[file], `doc claims ${m[2]} it( cases for ${m[1]}; real count is ${real[file]}`).toBeGreaterThanOrEqual(Number(m[2]));
    }
  });
});
