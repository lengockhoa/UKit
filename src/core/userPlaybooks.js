import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildUserPaths } from './userPaths.js';
// Cycle note: taskRouting.js (TASK-007) imports resolvePlaybook from this module,
// making this a cyclic import. Safe because WORKFLOW_POLICIES /
// WORKFLOW_POLICY_BY_MODE are only dereferenced inside function bodies at call
// time — never at module top-level — so the live binding is always initialized.
import { WORKFLOW_POLICIES, WORKFLOW_POLICY_BY_MODE } from '../index/taskRouting.js';

// TASK-007 (BL-009): playbooks also ship as files under the package's
// template_user/playbooks — the install pipeline seeds them into ~/.ukit, but
// a dev checkout or a pre-seed install should resolve them as builtin too.
const PACKAGE_BUILTIN_PLAYBOOK_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..', '..', 'template_user', 'playbooks',
);

// Playbook file format (SPEC FR-009): `playbooks/<id>.md` with optional
// frontmatter `---\nid: <id>\nlanes: [a, b]\n---` followed by the markdown body.
// Missing `id` → filename stem; missing `lanes` → []. A file whose body is empty
// after frontmatter, or that cannot be read/parsed, is skipped so resolution
// falls through to the next precedence level (builtin < user < project).

function parseFrontmatter(rawInput) {
  const raw = rawInput.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  if (!raw.startsWith('---\n')) {
    return { meta: {}, body: raw };
  }
  // Search from 3: in `---\n---` the closing fence's leading \n is the same
  // newline that terminates the opening fence.
  const fenceIndex = raw.indexOf('\n---', 3);
  if (fenceIndex === -1) {
    return null; // unterminated frontmatter → malformed file
  }
  const after = raw.slice(fenceIndex + 4);
  if (after.length > 0 && !after.startsWith('\n')) {
    return null; // `---x` is not a closing fence
  }
  const meta = {};
  for (const line of raw.slice(4, fenceIndex).split('\n')) {
    const match = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
    if (match) {
      meta[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  return { meta, body: after.replace(/^\n/, '') };
}

function parseLanes(value) {
  if (value == null || value === '') {
    return [];
  }
  const inner = value.startsWith('[') && value.endsWith(']')
    ? value.slice(1, -1)
    : value;
  return inner
    .split(',')
    .map((lane) => lane.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
}

// Returns {id, lanes, body, sourcePath} or null when the file is malformed or
// carries no usable body.
function parsePlaybookFile(raw, filePath) {
  const parsed = parseFrontmatter(raw);
  if (parsed === null) {
    return null;
  }
  const body = parsed.body.trim();
  if (body === '') {
    return null;
  }
  const stem = path.basename(filePath, '.md');
  return {
    id: typeof parsed.meta.id === 'string' && parsed.meta.id !== ''
      ? parsed.meta.id
      : stem,
    lanes: parseLanes(parsed.meta.lanes),
    body,
    sourcePath: filePath,
  };
}

async function readPlaybookFile(filePath) {
  let raw;
  try {
    raw = await fs.readFile(filePath, 'utf8');
  } catch {
    return null; // missing or unreadable → not a playbook at this level
  }
  const entry = parsePlaybookFile(raw, filePath);
  if (entry === null) {
    console.warn(`[UKit] Warning: skipping malformed playbook ${filePath}`);
  }
  return entry;
}

export async function loadPlaybooks(dir) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') {
      console.warn(`[UKit] Warning: cannot read playbook dir ${dir} — ${error.message}`);
    }
    return new Map();
  }
  const playbooks = new Map();
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) {
      continue;
    }
    const filePath = path.join(dir, entry.name);
    const playbook = await readPlaybookFile(filePath);
    if (playbook !== null) {
      playbooks.set(playbook.id, playbook);
    }
  }
  return playbooks;
}

function isSafePolicyName(policyName) {
  return (
    typeof policyName === 'string'
    && policyName !== ''
    && !policyName.includes('/')
    && !policyName.includes('\\')
    && !policyName.includes('..')
  );
}

export async function resolvePlaybook(
  policyName,
  { projectRoot, homeDir, builtins = WORKFLOW_POLICIES, builtinDir = PACKAGE_BUILTIN_PLAYBOOK_DIR } = {},
) {
  if (!isSafePolicyName(policyName)) {
    return null;
  }
  const candidates = [];
  if (projectRoot) {
    candidates.push({
      dir: path.join(projectRoot, '.ukit', 'playbooks'),
      source: 'project',
    });
  }
  candidates.push({
    dir: buildUserPaths({ homeDir }).playbooksDir,
    source: 'user',
  });
  // Packaged template_user files sit between the user tier and the inline
  // builtin table — a dev checkout resolves them the same as a seeded install.
  if (builtinDir) {
    candidates.push({ dir: builtinDir, source: 'builtin' });
  }
  for (const { dir, source } of candidates) {
    const playbook = await readPlaybookFile(path.join(dir, `${policyName}.md`));
    if (playbook !== null) {
      return { id: playbook.id, body: playbook.body, source };
    }
  }
  const builtinBody = builtins[policyName];
  if (typeof builtinBody === 'string' && builtinBody !== '') {
    return { id: policyName, body: builtinBody, source: 'builtin' };
  }
  return null;
}

export async function listPlaybooks(
  { projectRoot, homeDir, builtins = WORKFLOW_POLICIES, builtinDir = PACKAGE_BUILTIN_PLAYBOOK_DIR } = {},
) {
  // Builtin lanes are derived from the shipped lane→policy map (inverse of
  // WORKFLOW_POLICY_BY_MODE); injected builtins not in that map list no lanes.
  const builtinLanes = {};
  for (const [lane, policy] of Object.entries(WORKFLOW_POLICY_BY_MODE)) {
    (builtinLanes[policy] ??= []).push(lane);
  }
  const merged = new Map();
  for (const id of Object.keys(builtins)) {
    merged.set(id, { id, source: 'builtin', lanes: builtinLanes[id] ?? [] });
  }
  const userDir = buildUserPaths({ homeDir }).playbooksDir;
  for (const [dir, source] of [
    [builtinDir || null, 'builtin'],
    [userDir, 'user'],
    [projectRoot ? path.join(projectRoot, '.ukit', 'playbooks') : null, 'project'],
  ]) {
    if (dir === null) {
      continue;
    }
    for (const playbook of (await loadPlaybooks(dir)).values()) {
      merged.set(playbook.id, {
        id: playbook.id,
        source,
        lanes: playbook.lanes.length > 0 ? playbook.lanes : (builtinLanes[playbook.id] ?? playbook.lanes),
      });
    }
  }
  return [...merged.values()].sort((a, b) => a.id.localeCompare(b.id));
}
