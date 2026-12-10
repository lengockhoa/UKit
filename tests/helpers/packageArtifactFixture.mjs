// Shared fixtures for the packed-artifact test files (split from packageArtifact.test.js by behaviour).
// Module state is per test file (vitest isolates files), so each file packs and installs at most once.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { npmExecAsync, npmPath } from './npmExec.mjs';

export const execFileAsync = promisify(execFile);
export const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

// Shared once-per-file fixtures: the real `npm pack` + production install happen
// once (artifact is read-only for every test); dry-run pack metadata of the
// checkout is memoised and handed out as a fresh deep copy because tests mutate it.
let sharedDir = null;
let sharedArtifactPromise = null;
let sharedDryRunPromise = null;


export async function walkFiles(rootDir) {
  const stat = await fs.stat(rootDir);
  if (stat.isFile()) {
    return [rootDir];
  }

  const entries = await fs.readdir(rootDir, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const fullPath = path.join(rootDir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walkFiles(fullPath)));
    } else if (entry.isFile() && entry.name !== '.DS_Store') {
      files.push(fullPath);
    }
  }

  return files;
}

// npm `files` negation matching: `**` spans whole path segments (including zero
// segments), `*` stays within one segment, everything else is literal.
export function packGlobToRegExp(glob) {
  const segments = glob.split('/');
  let out = '';
  segments.forEach((segment, index) => {
    if (segment === '**') {
      out += index === segments.length - 1 ? '(?:[^/]+/)*[^/]*' : '(?:[^/]+/)*';
      return;
    }
    out += segment.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*');
    if (index < segments.length - 1) out += '/';
  });
  return new RegExp(`^${out}$`);
}

export function negatedPaths(relativePaths, negationPatterns) {
  const matchers = negationPatterns.map((pattern) => packGlobToRegExp(pattern));
  return relativePaths.filter((filePath) => matchers.some((re) => re.test(filePath)));
}

// npm `files` negation matching, with LAST-MATCH-WINS ordering applied on top
// as this repo's pack contract. Empirically (npm 10.9.4 packlist, verified
// against pack output 2026-10-19): a positive entry re-includes its files even
// when declared BEFORE the negation, but this contract pins the canonical
// exclusion-first/reinclusion-after order so the declaration stays unambiguous
// and a future strict-order packlist cannot silently swallow the runtime file.
// `**` spans whole path segments (including zero segments), `*` stays within
// one segment, everything else is literal (packGlobToRegExp below).
export function orderedPackPatternsFor(files) {
  return (files || []).map((entry) => ({
    pattern: entry.startsWith('!') ? entry.slice(1) : entry,
    negated: entry.startsWith('!'),
  }));
}

export function lastMatchingPackPattern(relativePath, orderedPatterns) {
  let last = null;
  for (const entry of orderedPatterns) {
    if (packGlobToRegExp(entry.pattern).test(relativePath)) {
      last = entry;
    }
  }
  return last;
}

// A packed path violates the exclusion contract only when its LAST matching
// pattern is still a negation; a positive entry after the negation is an
// intentional reinclusion, governed by APPROVED_PACK_REINCLUSIONS instead.
export function effectivelyExcludedPaths(relativePaths, orderedPatterns) {
  return relativePaths.filter(
    (filePath) => lastMatchingPackPattern(filePath, orderedPatterns)?.negated === true,
  );
}

// Positive entries that override an earlier negation. Each one is a deliberate
// runtime re-include and must be individually allowlisted (governance), so a
// hostile reinclusion cannot ride in behind an approved blanket exclusion.
export function reinclusionPatternsFor(files) {
  const orderedPatterns = orderedPackPatternsFor(files);
  const reinclusions = [];
  orderedPatterns.forEach((entry, index) => {
    if (entry.negated) return;
    const overridesNegation = orderedPatterns
      .slice(0, index)
      .some((earlier) => earlier.negated && packGlobToRegExp(earlier.pattern).test(entry.pattern));
    if (overridesNegation) reinclusions.push(entry.pattern);
  });
  return reinclusions;
}

export async function getSharedDir() {
  if (!sharedDir) sharedDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-package-artifact-shared-'));
  return sharedDir;
}

export async function getPackedFiles({ dryRun = true, packDestination = null, cwd = PACKAGE_ROOT }) {
  if (dryRun && !packDestination && cwd === PACKAGE_ROOT) {
    sharedDryRunPromise ??= runNpmPack({ dryRun, packDestination, cwd });
    return structuredClone(await sharedDryRunPromise);
  }
  return runNpmPack({ dryRun, packDestination, cwd });
}

export async function runNpmPack({ dryRun, packDestination, cwd }) {
  const cacheDir = path.join(await getSharedDir(), 'npm-cache');
  await fs.mkdir(cacheDir, { recursive: true });

  const args = ['pack'];
  if (dryRun) {
    args.push('--dry-run');
  }
  if (packDestination) {
    args.push('--pack-destination', npmPath(packDestination));
  }
  args.push('--json');

  const { stdout } = await npmExecAsync(args, {
    cwd,
    env: {
      ...process.env,
      npm_config_cache: cacheDir,
    },
  });

  return JSON.parse(stdout);
}

export function preparePackedArtifact() {
  sharedArtifactPromise ??= buildPackedArtifact();
  return sharedArtifactPromise;
}

export async function buildPackedArtifact() {
  const base = await getSharedDir();
  const packDestination = path.join(base, 'pack');
  await fs.mkdir(packDestination, { recursive: true });

  const [packMeta] = await getPackedFiles({ dryRun: false, packDestination });
  const tarballPath = path.join(packDestination, packMeta.filename);
  const consumerDir = path.join(base, 'package-consumer');
  await fs.mkdir(consumerDir);
  await fs.writeFile(path.join(consumerDir, 'package.json'), JSON.stringify({ private: true }));
  // Install the tarball with only its declared production graph, never checkout dependencies.
  await npmExecAsync([
    'install', '--prefix', npmPath(consumerDir), '--omit=dev', '--ignore-scripts',
    '--no-audit', '--no-fund', '--prefer-offline', npmPath(tarballPath),
  ], {
    cwd: base,
    env: { ...process.env, NODE_PATH: '', NODE_OPTIONS: '' },
    // Windows runners install the 8-target tarball much slower (observed 48-50 s on windows-latest).
    timeout: process.platform === 'win32' ? 150_000 : 45_000,
    maxBuffer: 4 * 1024 * 1024,
  });
  return path.join(consumerDir, 'node_modules', '@ngockhoale', 'ukit');
}

export async function installPackedCli({ projectDir, args = [] }) {
  const artifactRoot = await preparePackedArtifact();
  await execFileAsync('node', [path.join(artifactRoot, 'bin', 'ukit'), ...args], {
    cwd: projectDir,
  });
  return artifactRoot;
}

// skill-router.sh emits a fire-and-forget `route-task.mjs --decision-shadow`
// child per route (detached + unref + ignored stdio) whenever the resolved
// decision-plane stage is not 'off'. That child is unreachable from the test
// process, so it can still be running against the tmp project while afterEach
// rm's it and later assertions re-read state — nondeterministic. The tests
// here verify packaging/install contracts, not the shadow (covered by
// tests/decision/* and the memoryE2e decisionPlane lanes), so they disable the
// plane with its documented global emergency switch. resolveDecisionPlaneStage
// then returns 'off' and fireRouteDecisionShadow returns BEFORE any spawn:
// zero detached children by construction — deterministic completion, no
// bounded-poll/retry cleanup needed. Merge over whatever install wrote so the
// rest of the installed config stays byte-for-byte the shipped default.
export async function disableDecisionPlane(projectDir) {
  const configPath = path.join(projectDir, '.ukit', 'storage', 'config.json');
  let config = {};
  try {
    config = JSON.parse(await fs.readFile(configPath, 'utf8'));
    if (!config || typeof config !== 'object' || Array.isArray(config)) config = {};
  } catch {
    config = {};
  }
  config.decisionPlane = { ...(config.decisionPlane ?? {}), enabled: false };
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  await fs.writeFile(configPath, JSON.stringify(config, null, 2));
}


export async function cleanupShared() {
  if (sharedDir) await fs.rm(sharedDir, { recursive: true, force: true });
  sharedDir = null;
  sharedArtifactPromise = null;
  sharedDryRunPromise = null;
}

export function sharedDirPath() {
  return sharedDir;
}
