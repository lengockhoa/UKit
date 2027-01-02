import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadManifest } from '../manifest/loadManifest.js';
import {
  cleanupEmptyParents,
  contentHashes,
  copyFileRawExclusive,
  linkedFileInProject,
  removeFileOrLinkOnly,
  removeLinkOrDir,
  removeLinkOnly,
  resolveProjectRelativePath,
  writeFileAtomic,
} from './fileOps.js';
import { readInstallMetadata } from './metadata.js';
import { removeCodexDocLimit, removeCodexWindow } from './codexWindowConfig.js';
import { unregisterCodeMode } from './codeModeRegistration.js';
import { describeInterruption, readJournal } from './installJournal.js';
import { OWNER_BACKUP_SUFFIX } from './applyPlan.js';
import { cleanupOmpProjectConfig } from './ompProjectConfig.js';
import { ukitSettingsLeft } from './ompOwnerText.js';
import { ownerSettingsRemainder, settingsFormatOf } from './diffPlan.js';
import { removeIndexRefreshBlocksForUninstall } from '../index/gitHooks.js';
import { GATEWAY_RESILIENCE_ENV_DEFAULTS } from './gatewayResilienceEnv.js';
import { removeGitignoreBlock } from './ensureGitignore.js';
import { removeUnchangedManagedSections } from './managedTemplateMerge.js';
import { getIndexDir } from '../index/paths.js';
import { PROJECT_IMPORTANT_FILENAME } from './projectImportant.js';

// PROJECT_IMPORTANT.md is owner content, never UKit-managed. It must NEVER appear
// in ALLOWED_UNINSTALL_PREFIXES and is never deleted/renamed/chmodded/rewritten/
// tracked/followed. Before any destructive uninstall step a regular source gets a
// raw-byte backup beside it at the project root (never under .claude/.ukit/.codex/
// .omp — those may be deleted): `<name>.ukit-backup`, then `.ukit-backup.1`, `.2`, …
// via bounded exclusive-create collision walk. See docs/archive/specs/PROJECT_IMPORTANT_SPEC.md §15.
const IMPORTANT_BACKUP_SUFFIX = '.ukit-backup';
const IMPORTANT_BACKUP_COLLISION_LIMIT = 100;

function importantBackupCandidateName(index) {
  return index === 0
    ? `${PROJECT_IMPORTANT_FILENAME}${IMPORTANT_BACKUP_SUFFIX}`
    : `${PROJECT_IMPORTANT_FILENAME}${IMPORTANT_BACKUP_SUFFIX}.${index}`;
}

// Read-only inspection used by BOTH dry-run and real runs: resolves which backup
// candidate would be used without creating anything. An existing backup whose
// bytes already match the source is reused; a different-bytes or non-regular
// occupant pushes the walk to the next suffix. Nothing is ever overwritten.
async function planImportantBackup(projectRoot) {
  const sourcePath = path.join(projectRoot, PROJECT_IMPORTANT_FILENAME);
  const plan = {
    sourcePath,
    sourceBytes: null,
    sourceExists: false,
    sourceIsRegular: false,
    wouldBackup: false,
    backupPath: null,
    reused: false,
    exhausted: false,
    preservedPaths: [],
    backupWarnings: [],
  };

  let stat;
  try {
    stat = await fs.lstat(sourcePath); // lstat: never follow a source symlink
  } catch {
    return plan; // no source — nothing to preserve or back up
  }
  plan.sourceExists = true;
  plan.preservedPaths.push(sourcePath);

  if (!stat.isFile() || stat.isSymbolicLink()) {
    // Symlink/non-regular source: never followed or copied — preserved in place.
    plan.backupWarnings.push(
      `[UKit] ${PROJECT_IMPORTANT_FILENAME} is not a regular file; preserved in place without a backup. Run \`ukit doctor\`.`,
    );
    return plan;
  }
  plan.sourceIsRegular = true;
  plan.sourceBytes = await fs.readFile(sourcePath); // raw bytes, no decode

  for (let index = 0; index <= IMPORTANT_BACKUP_COLLISION_LIMIT; index += 1) {
    const candidatePath = path.join(projectRoot, importantBackupCandidateName(index));
    let candidateStat;
    try {
      candidateStat = await fs.lstat(candidatePath);
    } catch {
      candidateStat = null;
    }
    if (!candidateStat) {
      plan.wouldBackup = true;
      plan.backupPath = candidatePath;
      return plan;
    }
    if (candidateStat.isFile() && !candidateStat.isSymbolicLink()) {
      const existingBytes = await fs.readFile(candidatePath).catch(() => null);
      if (existingBytes && existingBytes.equals(plan.sourceBytes)) {
        plan.backupPath = candidatePath;
        plan.reused = true;
        return plan;
      }
    }
    // different bytes or non-regular — try next suffix
  }

  plan.exhausted = true;
  plan.backupWarnings.push(
    `[UKit] Backup name space exhausted (${IMPORTANT_BACKUP_COLLISION_LIMIT + 1} candidates in use); `
      + `${PROJECT_IMPORTANT_FILENAME} preserved in place without a backup. Free a backup slot and rerun \`ukit uninstall\`.`,
  );
  return plan;
}

// Real-run backup: byte-identical raw copy via exclusive create (COPYFILE_EXCL —
// never overwrites). EEXIST means the slot filled between plan and copy; the walk
// re-checks it (equal bytes → reuse, else next suffix). Any other failure cleans
// up a possible partial copy and ABORTS uninstall before managed deletion.
async function createImportantBackup(projectRoot, sourcePath, sourceBytes) {
  for (let index = 0; index <= IMPORTANT_BACKUP_COLLISION_LIMIT; index += 1) {
    const candidatePath = path.join(projectRoot, importantBackupCandidateName(index));
    let candidateStat;
    try {
      candidateStat = await fs.lstat(candidatePath);
    } catch {
      candidateStat = null;
    }
    if (candidateStat) {
      if (candidateStat.isFile() && !candidateStat.isSymbolicLink()) {
        const existingBytes = await fs.readFile(candidatePath).catch(() => null);
        if (existingBytes && existingBytes.equals(sourceBytes)) {
          return candidatePath; // reused — already byte-identical
        }
      }
      continue;
    }
    try {
      await copyFileRawExclusive(sourcePath, candidatePath); // preserves mode where supported
      return candidatePath;
    } catch (error) {
      if (error?.code === 'EEXIST') {
        // Lost the race — the slot now exists. Reuse it when its bytes match the
        // source; otherwise advance to the next suffix.
        try {
          const racedStat = await fs.lstat(candidatePath);
          if (racedStat.isFile() && !racedStat.isSymbolicLink()) {
            const racedBytes = await fs.readFile(candidatePath).catch(() => null);
            if (racedBytes && racedBytes.equals(sourceBytes)) {
              return candidatePath;
            }
          }
        } catch {
          // vanished again — either way, move on
        }
        continue;
      }
      try {
        await fs.rm(candidatePath, { force: true }); // clean partial backup
      } catch {
        // best-effort cleanup only
      }
      // Error carries no source content — only the failing operation.
      throw new Error(
        `[UKit] Uninstall aborted: could not back up ${PROJECT_IMPORTANT_FILENAME} (${error?.code || error?.message}). Managed paths were not removed.`,
        { cause: error },
      );
    }
  }
  throw new Error(
    `[UKit] Uninstall aborted: no free backup name for ${PROJECT_IMPORTANT_FILENAME} after ${IMPORTANT_BACKUP_COLLISION_LIMIT} collisions. Managed paths were not removed.`,
  );
}

// Use lstat (not access) so broken symlinks are also detected as existing.
async function pathExistsLstat(targetPath) {
  try {
    await fs.lstat(targetPath);
    return true;
  } catch {
    return false;
  }
}

const ALLOWED_UNINSTALL_PREFIXES = [
  'CLAUDE.md',
  'AGENTS.md',
  'docs/',
  '.claude/',
  // legacy: Antigravity adapter removed in v2.2.0; still cleaned up on repos that installed it
  '.antigravity/',
  '.codex/',
  '.omp/',
  '.ukit/',
  'opencode.json',
];

function normalizeToProjectRelative(projectRoot, absolutePath) {
  const root = path.resolve(projectRoot);
  const relative = path.relative(root, absolutePath);
  if (!relative) {
    return null;
  }
  return relative.replace(/\\/g, '/');
}

function isAllowedProjectPath(relativePath) {
  if (!relativePath) {
    return false;
  }

  return ALLOWED_UNINSTALL_PREFIXES.some((prefix) => {
    if (prefix.endsWith('/')) {
      // Only allow descendants under managed roots, never the root directory
      // itself (e.g. ".claude"). Deleting the root could remove user content.
      return relativePath.startsWith(prefix);
    }
    return relativePath === prefix;
  });
}

function isSameOrDescendantProjectPath(candidatePath, parentPath) {
  if (!candidatePath || !parentPath) {
    return false;
  }

  return candidatePath === parentPath || candidatePath.startsWith(`${parentPath}/`);
}

// A tracked path is only safe to delete when every directory between the project root
// and the entry itself is a real directory. The prefix allowlist above is purely
// lexical: if `.claude` (or any parent) is a symlink to somewhere outside the project,
// `fs.rm(recursive)` resolves THROUGH it and would delete whatever it points at —
// e.g. a shared dotfiles directory linked in as .claude. The entry itself may be a
// symlink (tracked links are unlinked, never followed); only its parents matter.
async function hasSymlinkedParent(projectRoot, absolutePath) {
  const root = path.resolve(projectRoot);
  const relative = path.relative(root, path.resolve(absolutePath));
  if (!relative || (relative === '..' || relative.startsWith(`..${path.sep}`)) || path.isAbsolute(relative)) {
    // Outside the project root entirely — nothing here is safe to delete.
    return true;
  }
  const segments = relative.split(path.sep);
  segments.pop(); // the entry itself is allowed to be a symlink (removeLinkOnly unlinks it)
  let current = root;
  for (const segment of segments) {
    current = path.join(current, segment);
    let stat;
    try {
      stat = await fs.lstat(current);
    } catch {
      return false; // missing parent — nothing to resolve through
    }
    if (stat.isSymbolicLink()) {
      return true;
    }
  }
  return false;
}

// CR-13: managed AI_HANDOFF templates are tracked with an optional sha256 (`h`). An
// owner-edited copy (hash differs, or no hash and bytes differ from the shipped template)
// must survive uninstall. The managed set is DERIVED from the manifest's
// managedChildStrategies, never hardcoded, so a new managed child is covered automatically.
const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Install writes the shipped root .gitignore only where the project had none (mergeStrategy: skip). Once its UKit block
// is gone, a file that is still byte-for-byte that template is UKit's alone: left behind it keeps ignoring /CLAUDE.md,
// /AGENTS.md and docs/STATUS.md, so an instruction file the owner writes later never reaches git. Same sources as buildPlan.
const normShipped = (text) => text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\s+$/, '');

// A regular file whose text is still one of the shipped texts is removed; anything else is the owner's and stays.
async function removeIfShippedText(abs, shippedTexts) {
  const st = await fs.lstat(abs).catch(() => null);
  if (!st || !st.isFile()) return false;
  const current = normShipped(await fs.readFile(abs, 'utf8').catch(() => ''));
  if (!current || !shippedTexts.some((text) => normShipped(text) === current)) return false;
  await fs.unlink(abs);
  return true;
}

async function removeUntouchedShippedGitignore(projectRoot) {
  const abs = path.join(projectRoot, '.gitignore');
  const templateDir = path.join(PACKAGE_ROOT, 'template_project');
  const shipped = [];
  const own = await fs.readFile(path.join(templateDir, '.gitignore'), 'utf8').catch(() => null);
  if (own !== null) shipped.push(own);
  const renamed = await fs.readFile(path.join(templateDir, '.npmignore'), 'utf8').catch(() => null);
  if (renamed !== null && /^node_modules\/?$/m.test(renamed)) shipped.push(renamed);
  return removeIfShippedText(abs, shipped);
}

// Same for .claude/.gitattributes (also mergeStrategy: skip): left alone it keeps a .claude/ folder in the project.
async function removeUntouchedShippedGitattributes(projectRoot) {
  const abs = path.join(projectRoot, '.claude', '.gitattributes');
  if (await hasSymlinkedParent(projectRoot, abs)) return null;
  const shipped = await fs.readFile(path.join(PACKAGE_ROOT, 'template_project', '.claude', '.gitattributes'), 'utf8').catch(() => null);
  return shipped !== null && await removeIfShippedText(abs, [shipped]) ? abs : null;
}

async function managedTemplateMap() {
  const manifest = await loadManifest(path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml'));
  const map = new Map(); // project-relative target path -> shipped template absolute path
  for (const item of manifest.items ?? manifest.files ?? []) {
    for (const [childKey, strategy] of Object.entries(item.managedChildStrategies ?? {})) {
      if (strategy !== 'managed_template') continue;
      map.set(
        path.posix.join(item.targetPath, childKey),
        path.join(PACKAGE_ROOT, 'template_project', item.sourceTemplate, childKey),
      );
    }
  }
  return map;
}

const sha256Hex = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// lstat-first sidecar inspection shared by the tracked-entry loop and dry-run listing:
// a symlink/non-regular file is never read through or claimed as UKit's.
async function readSidecarState(sidecarPath) {
  let stat;
  try {
    stat = await fs.lstat(sidecarPath);
  } catch (error) {
    return error?.code === 'ENOENT' ? { state: 'absent' } : { state: 'unreadable' };
  }
  if (stat.isSymbolicLink() || !stat.isFile()) {
    return { state: 'non-regular' };
  }
  try {
    const bytes = await fs.readFile(sidecarPath);
    return { state: 'file', hash: sha256Hex(bytes) };
  } catch {
    return { state: 'unreadable' };
  }
}

// true = owner-edited (keep it). Missing/non-regular entries are not "owner content"
// and fall through to the normal removal path (which refuses real directories).
async function isOwnerEditedManagedFile(absolutePath, relativePath, managedMap, recordedHash) {
  const isManaged = managedMap.has(relativePath);
  if (!isManaged && typeof recordedHash !== 'string') {
    return false;
  }
  let stat;
  try {
    stat = await fs.lstat(absolutePath);
  } catch {
    return false;
  }
  if (!stat.isFile()) {
    return false;
  }
  const current = await fs.readFile(absolutePath);
  if (typeof recordedHash === 'string') {
    return !contentHashes(current).includes(recordedHash);
  }
  // Legacy managed entry with no recorded hash: compare against the shipped template bytes.
  // If the template cannot be read, keep the file rather than risk deleting owner content.
  const templateAbs = managedMap.get(relativePath);
  const shipped = await fs.readFile(templateAbs).catch(() => null);
  return shipped === null || !contentHashes(current).includes(sha256Hex(shipped));
}

// Splits a directory into what may be removed and the owner backups that stay. A subtree holding none is one entry.
// A backup put back in place (`restored`) is not kept: the owner's file is where it was.
async function removalAroundOwnerBackups(dir, restored = new Set()) {
  const remove = [];
  const kept = [];
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const inner = await removalAroundOwnerBackups(abs, restored);
      if (inner.kept.length === 0) remove.push({ abs, recursive: true });
      else {
        remove.push(...inner.remove);
        kept.push(...inner.kept);
      }
    } else if (entry.isFile() && entry.name.endsWith(OWNER_BACKUP_SUFFIX) && !restored.has(abs)) {
      kept.push(abs);
    } else {
      remove.push({ abs, recursive: false });
    }
  }
  return { remove, kept };
}

// Hardcoded fallback for installs that predate file tracking (no 'files' field
// in install.json). New installs always have a 'files' list, so this fallback
// only applies when upgrading from a very old UKit version.
//
// W2-C5: the list is SHAPE-annotated. `dirPaths` are entries that were always
// directories in legacy installs; `filePaths` are file/symlink entries. Only a
// dirPaths entry that lstat confirms is a real directory gets recursive
// removal — a file-shaped path must NEVER be rm -rf'd, because a user
// directory planted at e.g. CLAUDE.md is user content, not a managed dir.
function buildFallbackPaths(projectRoot) {
  const stateDir = path.join(projectRoot, '.claude', 'ukit', '.ukit');
  return {
    filePaths: [
      path.join(projectRoot, 'CLAUDE.md'),
      path.join(projectRoot, 'AGENTS.md'),
      path.join(projectRoot, '.claude', 'commands', 'ukit.md'),
      path.join(projectRoot, '.claude', 'ukit', 'scripts', 'setup-mcp.sh'),
      path.join(projectRoot, '.claude', 'ukit', '.env.example'),
      path.join(projectRoot, '.claude', 'ukit', 'permission-usage.json'),
      path.join(projectRoot, '.claude', 'ukit', 'permission-audit.log'),
      // legacy: Antigravity adapter removed in v2.2.0; still cleaned up on repos that installed it
      path.join(projectRoot, '.antigravity', 'rules', 'rules.md'),
      path.join(projectRoot, '.antigravity', 'README.md'),
      path.join(projectRoot, '.codex', 'README.md'),
      path.join(projectRoot, 'opencode.json'),
      // omp adapter — 11 managed files, no symlinks (the adapter creates none)
      path.join(projectRoot, '.omp', 'AGENTS.md'),
      path.join(projectRoot, '.omp', 'RULES.md'),
      path.join(projectRoot, '.omp', 'config.yml'),
      path.join(projectRoot, '.omp', 'README.md'),
      path.join(projectRoot, '.omp', 'hooks', 'pre', 'ukit-bridge.js'),
      path.join(projectRoot, '.omp', 'agents', 'bug-debugger.md'),
      path.join(projectRoot, '.omp', 'agents', 'code-reviewer.md'),
      path.join(projectRoot, '.omp', 'agents', 'feature-implementer.md'),
      path.join(projectRoot, '.omp', 'agents', 'handoff-planner.md'),
      path.join(projectRoot, '.omp', 'agents', 'ukit-small-task-maintainer.md'),
      path.join(projectRoot, '.omp', 'agents', 'ukit-vision-analyst.md'),
      path.join(projectRoot, '.omp', 'agents', 'ukit-deep-reasoner.md'),
    ],
    dirPaths: [
      // legacy MCP venv — a real directory in old installs (contained .venv/)
      path.join(projectRoot, '.claude', 'ukit', 'mcp'),
      path.join(projectRoot, '.ukit'),
      stateDir,
    ],
    linkPaths: [
      // legacy: Antigravity adapter removed in v2.2.0; still cleaned up on repos that installed it
      path.join(projectRoot, '.antigravity', 'skills'),
      path.join(projectRoot, '.antigravity', 'ukit'),
      path.join(projectRoot, '.codex', 'skills'),
      path.join(projectRoot, '.codex', 'ukit'),
    ],
  };
}

// W2-C5: `recursive: true` is earned, not assumed — only for a declared
// dir-shaped entry that lstat currently confirms is a real directory.
// Files, symlinks-to-anything, FIFOs, and vanished paths all fall back to
// removeFileOrLinkOnly semantics (non-recursive), so a user directory sitting
// at a file-shaped fallback path is refused instead of rm -rf'd.
async function classifyLegacyFallbackPaths(filePaths, dirPaths) {
  const regularPaths = [];
  const add = async (abs, declaredDir) => {
    if (!declaredDir) {
      regularPaths.push({ abs, recursive: false });
      return;
    }
    let stat;
    try {
      stat = await fs.lstat(abs);
    } catch {
      stat = null; // missing or inaccessible — non-recursive unlink attempt is safe
    }
    const realDir = Boolean(stat?.isDirectory() && !stat.isSymbolicLink());
    regularPaths.push({ abs, recursive: realDir });
  };
  for (const abs of filePaths) {
    await add(abs, false);
  }
  for (const abs of dirPaths) {
    await add(abs, true);
  }
  return regularPaths;
}

// Read-only, symlinks followed: '' for anything that is not a readable file.
async function readOwnerText(file) {
  const stats = await fs.stat(file).catch(() => null);
  return stats?.isFile() ? fs.readFile(file, 'utf8').catch(() => '') : '';
}

// Broad entries of the settings.local.json seed. The file is the owner's and stays, so say what it still grants.
const BROAD_SEED_ALLOWS = ['Bash(bash:*)', 'Bash(curl:*)', 'Bash(python3:*)'];

async function warnBroadLocalAllows(file) {
  let found = [];
  try {
    const { permissions } = JSON.parse((await readOwnerText(file)).replace(/^\uFEFF/, ''));
    const held = [permissions.deny, permissions.ask].flat();
    found = BROAD_SEED_ALLOWS.filter((entry) => permissions.allow.includes(entry) && !held.includes(entry));
  } catch {
    return;
  }
  if (found.length > 0) {
    console.warn(`[UKit] .claude/settings.local.json stays and still allows commands such as ${found.join(', ')} without asking. Review or remove it by hand.`);
  }
}

export async function uninstallUkit({ projectRoot, dryRun = false }) {
  const installMetaPath = path.join(projectRoot, '.claude', 'ukit', '.ukit', 'install.json');

  // Read and validate install.json — checking existence alone is not sufficient.
  // An attacker (or confused user) could forge the file to trigger uninstall of
  // the hardcoded managed paths. Requiring 'tool: ukit' ensures the file was
  // written by the UKit installer, not created manually.
  // FR-002 (TASK-C93-002): corruption is NOT absence. A malformed ledger rejects
  // with InstallMetadataError and non-parse fs errors (EISDIR, EACCES, …)
  // propagate — neither may fall through to the no-install result, which would
  // report a clean uninstall while orphaning every managed file. Absent file
  // alone still maps to null → wasInstalled:false.
  const installData = await readInstallMetadata(installMetaPath);
  if (!installData || installData.tool !== 'ukit') {
    // A first install stopped before its ledger was written leaves files that only its journal remembers.
    const interrupted = describeInterruption(await readJournal(installMetaPath));
    return { removed: 0, attempted: 0, wasInstalled: false, ...(interrupted ? { interrupted } : {}) };
  }

  // Build the deletion list. When install.json contains a 'files' manifest (written
  // by new UKit versions), use it for precise ownership — only delete files UKit
  // actually created. Fall back to the hardcoded list for old installs.
  let regularPaths;
  let linkPaths;
  const preservedOwnerEdited = [];
  const preservedSidecars = [];

  const stateDir = path.join(projectRoot, '.claude', 'ukit', '.ukit');

  if (Array.isArray(installData.files)) {
    // New format: tracked files give us ownership metadata even when the list is
    // empty. Skip invalid entries to avoid path traversal.
    // stateDir is always UKit-owned and removed recursively; every tracked
    // entry is a file/link, so a real directory at a tracked path is user
    // content and must be refused (removeFileOrLinkOnly), never rm -rf'd.
    regularPaths = [{ abs: stateDir, recursive: true }];
    linkPaths = [];

    // Two arrays for two unrelated meanings: invalidPaths are suspicious (forged
    // or corrupt metadata pointing outside managed prefixes) and always worth a
    // warning; linkChildPaths are routine (a tracked file under a tracked link
    // that gets removed along with its parent) and must never warn.
    const invalidPaths = [];
    const linkChildPaths = [];
    const trackedEntries = [];

    for (const entry of installData.files) {
      const relPath = typeof entry === 'string' ? entry : entry?.p;
      const type = typeof entry === 'string' ? 'file' : typeof entry?.t === 'string' ? entry.t : 'file';
      const absolutePath = resolveProjectRelativePath(projectRoot, relPath);
      if (!absolutePath) {
        continue;
      }

      const normalizedRelative = normalizeToProjectRelative(projectRoot, absolutePath);
      if (!isAllowedProjectPath(normalizedRelative)) {
        invalidPaths.push(relPath ?? normalizedRelative ?? absolutePath);
        continue;
      }

      const recordedHash = typeof entry === 'object' && typeof entry?.h === 'string' ? entry.h : null;
      trackedEntries.push({ absolutePath, normalizedRelative, type, recordedHash });
    }
    const managedMap = await managedTemplateMap();

    const trackedLinkRelativePaths = [
      ...new Set(trackedEntries.filter((entry) => entry.type === 'link').map((entry) => entry.normalizedRelative)),
    ];

    for (const entry of trackedEntries) {
      if (entry.type === 'link') {
        linkPaths.push(entry.absolutePath);
        continue;
      }

      const isUnderTrackedLinkPath = trackedLinkRelativePaths.some((linkRelativePath) =>
        isSameOrDescendantProjectPath(entry.normalizedRelative, linkRelativePath),
      );

      if (isUnderTrackedLinkPath) {
        linkChildPaths.push(entry.normalizedRelative);
        continue;
      }

      // CR-13: an owner-edited managed template is kept byte-identical and reported.
      // A section-managed file with no recorded hash (CLAUDE.md, AGENTS.md) was merged into the owner's own file:
      // install records `h` only when the bytes on disk are UKit's template.
      const mergedWithOwnerText = entry.recordedHash === null
        && !managedMap.has(entry.normalizedRelative)
        && Boolean(installData.managedSections?.[entry.normalizedRelative])
        && await fs.lstat(entry.absolutePath).then((st) => st.isFile(), () => false);
      const ownerEdited = mergedWithOwnerText || await isOwnerEditedManagedFile(
        entry.absolutePath,
        entry.normalizedRelative,
        managedMap,
        entry.recordedHash,
      );
      if (ownerEdited) {
        preservedOwnerEdited.push(entry.absolutePath);
      } else {
        regularPaths.push({ abs: entry.absolutePath, recursive: false });
      }
      // CR-13: a `.ukit-new` sidecar is removed ONLY when install.json recorded the
      // sha256 of exactly these bytes. The filename is not provenance: an owner-authored
      // or owner-modified `.ukit-new` is preserved (and reported), never deleted.
      const sidecarAbs = `${entry.absolutePath}.ukit-new`;
      const sidecarRel = `${entry.normalizedRelative}.ukit-new`;
      const recordedSidecarHash = installData.sidecars?.[sidecarRel];
      const sidecarState = await readSidecarState(sidecarAbs);
      // Also attributable: bytes equal to the shipped template (what old versions wrote).
      const shippedForSidecar = managedMap.has(entry.normalizedRelative) && sidecarState.state === 'file'
        ? await fs.readFile(managedMap.get(entry.normalizedRelative)).catch(() => null)
        : null;
      if (sidecarState.state === 'file' && (
        (typeof recordedSidecarHash === 'string' && recordedSidecarHash === sidecarState.hash)
        || (shippedForSidecar !== null && sha256Hex(shippedForSidecar) === sidecarState.hash)
      )) {
        regularPaths.push({ abs: sidecarAbs, recursive: false });
      } else if (sidecarState.state !== 'absent') {
        preservedSidecars.push(sidecarAbs);
      }
    }

    if (invalidPaths.length > 0) {
      console.warn('[UKit] Skipping invalid uninstall paths from install metadata:', invalidPaths);
    }
  } else {
    // Old format (no files list): fall back to hardcoded managed paths.
    // NOTE: docs/PROJECT.md, MEMORY.md, STATUS.md, TASKS.md, WORKLOG.md are intentionally excluded.
    // These are user-created content (mergeStrategy: skip) — deleting them
    // would cause data loss. Users must remove them manually if desired.
    const fallback = buildFallbackPaths(projectRoot);
    // W2-C5: recursive removal is reserved for declared dir entries that lstat
    // confirms are real directories. File-shaped entries always go through the
    // non-recursive remover so a user dir at a file path is refused.
    regularPaths = await classifyLegacyFallbackPaths(fallback.filePaths, fallback.dirPaths);
    linkPaths = fallback.linkPaths;
  }


  // Section-managed files (CLAUDE.md, AGENTS.md, agent definitions such as .claude/agents/code-reviewer.md) that hold
  // the owner's own text next to UKit's sections: the sections UKit wrote and the owner never touched come out, or the
  // file keeps telling the agent to use hooks and skills that are gone. Only paths tracked above can be in the kept list.
  const instructionRewrites = [];
  const sectionRecords = installData.managedSections && typeof installData.managedSections === 'object'
    && !Array.isArray(installData.managedSections) ? installData.managedSections : {};
  for (const rel of Object.keys(sectionRecords)) {
    const abs = path.join(projectRoot, rel);
    const keptIdx = preservedOwnerEdited.indexOf(abs);
    const record = sectionRecords[rel];
    if (keptIdx === -1 || !record) continue;
    const st = await fs.lstat(abs).catch(() => null);
    if (!st || !st.isFile() || await hasSymlinkedParent(projectRoot, abs)) continue;
    const bytes = await fs.readFile(abs);
    const text = bytes.toString('utf8');
    // Only plain UTF-8 is rewritten: any other encoding is left as it is.
    if (!Buffer.from(text, 'utf8').equals(bytes) || text.includes('\0')) continue;
    const outcome = removeUnchangedManagedSections({ existing: text, recorded: record, markdown: /\.md$/i.test(rel) });
    if (!outcome.changed) continue;
    // An agent file is only valid with its front matter: when UKit's own front matter would go but owner sections
    // stay, the file is UKit's agent that the owner extended, and it is kept as it is.
    const startsWithFrontMatter = (value) => /^\uFEFF?---\r?\n/.test(value);
    if (outcome.content !== null && startsWithFrontMatter(text) && !startsWithFrontMatter(outcome.content)) continue;
    if (outcome.content === null) {
      preservedOwnerEdited.splice(keptIdx, 1);
      regularPaths.push({ abs, recursive: false });
    } else {
      instructionRewrites.push({ abs, text: outcome.content });
    }
  }

  // .omp/config.yml is user-shared: revert only what UKit owns instead of deleting it.
  const ompConfigAbs = path.join(projectRoot, '.omp', 'config.yml');
  let ompConfigRewrite = null;
  const ompIdx = regularPaths.findIndex((p) => p.abs === ompConfigAbs);
  // Edited since the last install: UKit's part still comes out, unless the path is a link the owner made.
  const ompEdited = preservedOwnerEdited.indexOf(ompConfigAbs);
  const ompOwnerLink = ompEdited !== -1 && await fs.lstat(ompConfigAbs).then((st) => st.isSymbolicLink(), () => false);
  if (ompIdx !== -1 || (ompEdited !== -1 && !ompOwnerLink)) {
    const currentText = await fs.readFile(ompConfigAbs, 'utf8').catch(() => null);
    if (currentText !== null) {
      let outcome;
      try {
        outcome = cleanupOmpProjectConfig(currentText, installData.ompConfigOwnership ?? null);
      } catch (error) {
        outcome = { text: currentText, warning: `cleanup skipped: ${error?.message ?? error}` };
      }
      if (outcome.warning) {
        console.warn(`[UKit] .omp/config.yml kept: ${outcome.warning}`);
      }
      const left = outcome.text === null ? [] : ukitSettingsLeft(outcome.text, installData.ompConfigOwnership);
      if (left.length > 0) {
        console.warn(`[UKit] .omp/config.yml still holds UKit settings: ${left.join(', ')}. Remove them by hand.`);
      }
      if (outcome.text !== null) {
        if (ompIdx !== -1) regularPaths.splice(ompIdx, 1); // not deleted: rewritten (or kept) below
        if (outcome.text !== currentText) ompConfigRewrite = outcome.text;
      } else if (ompEdited !== -1) {
        preservedOwnerEdited.splice(ompEdited, 1);
        regularPaths.push({ abs: ompConfigAbs, recursive: false });
      }
    }
  }

  const settingsLocalAbs = path.join(projectRoot, '.claude', 'settings.local.json');
  if (!regularPaths.some((p) => p.abs === settingsLocalAbs)) await warnBroadLocalAllows(settingsLocalAbs);

  // .claude/settings.json is user-shared too: take out UKit's hooks and defaults, keep the owner's. An edit made after
  // the last install lands in preservedOwnerEdited; it gets the same treatment, or its hooks would call deleted scripts.
  const settingsAbs = path.join(projectRoot, '.claude', 'settings.json');
  let settingsRewrite = null;
  let settingsTarget = settingsAbs;
  const settingsIdx = regularPaths.findIndex((p) => p.abs === settingsAbs);
  const settingsEdited = preservedOwnerEdited.indexOf(settingsAbs);
  if (settingsIdx !== -1 || settingsEdited !== -1) {
    // A symlinked settings file is the owner's arrangement: the link stays. Install wrote through it only inside the
    // project, so only there is there anything to take out.
    const linked = await linkedFileInProject(projectRoot, settingsAbs);
    if (linked === null && settingsIdx !== -1) regularPaths.splice(settingsIdx, 1);
    if (linked) settingsTarget = linked;
    const isFile = linked !== null && await fs.stat(settingsTarget).then((st) => st.isFile(), () => false);
    const currentText = isFile ? await fs.readFile(settingsTarget, 'utf8').catch(() => null) : null;
    const template = await fs.readFile(path.join(PACKAGE_ROOT, 'template_project', '.claude', 'settings.json'), 'utf8').catch(() => null);
    if (currentText !== null) {
      const unfinished = await readJournal(installMetaPath);
      const text = ownerSettingsRemainder(currentText, template, {
        gatewayDefaults: GATEWAY_RESILIENCE_ENV_DEFAULTS,
        shippedDefaults: installData.settingsShippedDefaults ?? null,
        // A later install that died left the newer record in its journal: it no longer names what the owner removed.
        format: (describeInterruption(unfinished) && unfinished.settingsFormat)
          || (installData.settingsFormat ?? settingsFormatOf(installData.settingsOriginal)),
      });
      if (linked && text === null) {
        // Nothing of the owner's is left in the target; the link and the file stay, emptied of UKit's part.
        if (settingsIdx !== -1) regularPaths.splice(settingsIdx, 1);
        settingsRewrite = '{}\n';
      } else if (text === null && settingsEdited !== -1) {
        preservedOwnerEdited.splice(settingsEdited, 1);
        regularPaths.push({ abs: settingsAbs, recursive: false });
      } else if (text !== null) {
        if (settingsIdx !== -1) regularPaths.splice(settingsIdx, 1);
        if (settingsEdited === -1) preservedOwnerEdited.push(settingsAbs);
        if (text !== currentText) settingsRewrite = text;
      }
    }
  }

  // The owner's own file that install replaced (install.json `ownerOriginals`): while UKit's copy is unchanged, the
  // owner's original comes back from its backup instead of the path being left empty.
  const restores = [];
  const backupsDir = path.join(stateDir, 'backups');
  const originals = installData.ownerOriginals && typeof installData.ownerOriginals === 'object'
    && !Array.isArray(installData.ownerOriginals) ? installData.ownerOriginals : {};
  for (const [rel, backupRel] of Object.entries(originals)) {
    if (typeof backupRel !== 'string') continue;
    const abs = path.resolve(projectRoot, rel);
    const backupAbs = path.resolve(projectRoot, backupRel);
    const idx = regularPaths.findIndex((p) => p.abs === abs && !p.recursive);
    if (idx === -1 || !backupAbs.startsWith(backupsDir + path.sep) || !backupAbs.endsWith(OWNER_BACKUP_SUFFIX)) continue;
    if (await hasSymlinkedParent(projectRoot, abs) || await hasSymlinkedParent(projectRoot, backupAbs)) continue;
    const isFile = (p) => fs.lstat(p).then((st) => st.isFile(), () => false);
    if (!(await isFile(abs)) || !(await isFile(backupAbs))) continue;
    const bytes = await fs.readFile(backupAbs).catch(() => null);
    if (bytes === null) continue;
    regularPaths.splice(idx, 1);
    restores.push({ abs, bytes, backupAbs });
  }
  const restoredBackups = new Set(restores.map((r) => r.backupAbs));

  // The `.edited.bak` files are the only copy of what install replaced; the state dir goes around them.
  const stateIdx = regularPaths.findIndex((p) => p.abs === stateDir);
  if (stateIdx !== -1 && !(await hasSymlinkedParent(projectRoot, path.join(stateDir, 'backups', 'x')))) {
    const aroundKept = await removalAroundOwnerBackups(stateDir, restoredBackups);
    if (aroundKept.kept.length > 0) {
      regularPaths.splice(stateIdx, 1, ...aroundKept.remove);
      preservedOwnerEdited.push(...aroundKept.kept);
    }
  }

  // The source index is UKit's own build output; left behind it loses its ignore rule with the .gitignore block.
  const indexDir = getIndexDir(projectRoot);
  const indexMeta = await fs.readFile(path.join(indexDir, 'meta.json'), 'utf8').then(JSON.parse).catch(() => null);
  if (typeof indexMeta?.schemaVersion === 'number' && await fs.lstat(indexDir).then((st) => st.isDirectory(), () => false)) {
    regularPaths.push({ abs: indexDir, recursive: true });
  }

  const allEntries = [
    ...regularPaths.map(({ abs, recursive }) => ({ abs, useLink: false, recursive })),
    ...linkPaths.map((abs) => ({ abs, useLink: true, recursive: false })),
  ];

  // Never delete through a symlinked parent — see hasSymlinkedParent. Skipped entries
  // are reported (dryRun and real run alike) so the user sees exactly what was refused.
  const skippedSymlinkParents = [];
  const safeEntries = [];
  for (const entry of allEntries) {
    if (await hasSymlinkedParent(projectRoot, entry.abs)) {
      skippedSymlinkParents.push(entry.abs);
    } else {
      safeEntries.push(entry);
    }
  }
  if (skippedSymlinkParents.length > 0) {
    console.warn(
      '[UKit] Refusing to remove paths whose parent directories are symlinks (deleting them would escape the project root):',
      skippedSymlinkParents,
    );
  }

  // PROJECT_IMPORTANT.md preservation — read-only plan first (spec §15). The
  // source is never touched: only inspected via lstat + readFile.
  const importantPlan = await planImportantBackup(projectRoot);

  if (dryRun) {
    // Dry run creates nothing: report the collision-resolved candidate and the
    // preserved/refused state only. lstat (not access) keeps broken symlinks visible.
    const wouldRemove = [];
    for (const { abs } of safeEntries) {
      if (await pathExistsLstat(abs)) wouldRemove.push(abs);
    }
    return {
      removed: 0,
      attempted: allEntries.length,
      wasInstalled: true,
      wouldRemove,
      wouldBackup: importantPlan.wouldBackup,
      backupPaths: importantPlan.backupPath ? [importantPlan.backupPath] : [],
      preservedPaths: importantPlan.preservedPaths,
      backupWarnings: importantPlan.backupWarnings,
      skippedSymlinkParents,
      preservedOwnerEdited,
      preservedSidecars,
      restoredOriginals: restores.map((r) => r.abs),
    };
  }

  // Backup runs BEFORE any destructive step. A failure here aborts uninstall —
  // managed paths stay intact and the source is never modified.
  const backupPaths = [];
  if (importantPlan.wouldBackup) {
    const backupPath = await createImportantBackup(
      projectRoot,
      importantPlan.sourcePath,
      importantPlan.sourceBytes,
    );
    backupPaths.push(backupPath);
  } else if (importantPlan.backupPath && importantPlan.reused) {
    backupPaths.push(importantPlan.backupPath); // existing byte-identical backup
  }

  await removeIndexRefreshBlocksForUninstall({ projectRoot }).catch((error) => {
    console.warn(`[UKit] Could not take UKit's block out of the git hooks: ${error.message}`);
  });

  await removeCodexWindow(projectRoot).catch((error) => {
    console.warn(`[UKit] Could not take UKit's context window out of .codex/config.toml: ${error.message}`);
  });
  await removeCodexDocLimit(projectRoot).catch((error) => {
    console.warn(`[UKit] Could not take UKit's AGENTS.md size limit out of .codex/config.toml: ${error.message}`);
  });
  // Only the `ukit-codemode` entry goes; the legacy MCP clean-up above/below matches exact legacy paths and never this one.
  await unregisterCodeMode({ projectRoot }).catch((error) => {
    console.warn(`[UKit] Could not take the Code Mode MCP entry out of .mcp.json / .codex/config.toml: ${error.message}`);
  });

  // The rewrite is not part of safeEntries, so it needs its own symlinked-parent guard:
  // a linked .omp would otherwise redirect the write outside the project.
  if (ompConfigRewrite !== null && await hasSymlinkedParent(projectRoot, ompConfigAbs)) {
    console.warn('[UKit] Refusing to rewrite .omp/config.yml: a parent directory is a symlink.');
  } else if (ompConfigRewrite !== null) {
    await fs.writeFile(ompConfigAbs, ompConfigRewrite, 'utf8');
  }
  for (const { abs, text } of instructionRewrites) await writeFileAtomic(abs, text);
  for (const { abs, bytes } of restores) await writeFileAtomic(abs, bytes);
  if (settingsRewrite !== null && await hasSymlinkedParent(projectRoot, settingsAbs)) {
    console.warn('[UKit] Refusing to rewrite .claude/settings.json: a parent directory is a symlink.');
  } else if (settingsRewrite !== null && settingsTarget !== settingsAbs) {
    await writeFileAtomic(settingsTarget, settingsRewrite);
  } else if (settingsRewrite !== null) {
    await writeFileAtomic(settingsAbs, settingsRewrite);
  }

  // Remove all paths in parallel. Tracked file entries use removeFileOrLinkOnly:
  // a real directory at a tracked path is user content (the user replaced the
  // managed file) and is refused — same protection link entries already had.
  const results = await Promise.all(
    safeEntries.map(({ abs, useLink, recursive }) => {
      const remove = useLink ? removeLinkOnly : recursive ? removeLinkOrDir : removeFileOrLinkOnly;
      return remove(abs).then((didRemove) => ({ abs, didRemove, recursive }));
    }),
  );

  // Surface refused real directories instead of silently leaving them behind —
  // matches the link-update warning in applyPlan.js.
  const refusedDirs = [];
  for (const { abs, didRemove, recursive } of results) {
    if (didRemove || recursive) continue;
    try {
      const stat = await fs.lstat(abs);
      if (stat.isDirectory() && !stat.isSymbolicLink()) refusedDirs.push(abs);
    } catch {
      // vanished — nothing to report
    }
  }
  if (refusedDirs.length > 0) {
    console.warn(
      '[UKit] Warning: skipping tracked paths that now exist as real directories (possible user content). Remove them manually if intended:',
      refusedDirs,
    );
  }

  // Clean up .gitignore block added during install
  await removeGitignoreBlock(projectRoot);
  await removeUntouchedShippedGitignore(projectRoot);
  const removedGitattributes = await removeUntouchedShippedGitattributes(projectRoot);

  let removed = 0;
  const removedPaths = [];
  for (const { abs, didRemove } of results) {
    if (didRemove) {
      removed += 1;
      removedPaths.push(abs);
    }
  }

  if (removedGitattributes) removedPaths.push(removedGitattributes);
  const deepestRemovedPaths = [...new Set(removedPaths)]
    .sort((left, right) => right.length - left.length);
  for (const removedPath of deepestRemovedPaths) {
    await cleanupEmptyParents(removedPath, projectRoot);
  }

  return {
    removed,
    attempted: allEntries.length,
    wasInstalled: true,
    wouldBackup: importantPlan.wouldBackup,
    backupPaths,
    preservedPaths: importantPlan.preservedPaths,
    backupWarnings: importantPlan.backupWarnings,
    skippedSymlinkParents,
    preservedOwnerEdited,
    preservedSidecars,
    restoredOriginals: restores.map((r) => r.abs),
  };
}
