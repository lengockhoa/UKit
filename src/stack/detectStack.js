import fs from 'node:fs/promises';
import path from 'node:path';
import { pathExists, readJsonIfExists } from '../core/fileOps.js';

const FRONTEND_DEPENDENCIES = ['react', 'vue', 'nuxt', 'next', 'svelte', '@angular/core', 'vite'];
const BACKEND_API_DEPENDENCIES = ['express', 'fastify', '@nestjs/core', 'koa', 'hapi', 'hono'];
const POSTGRES_DEPENDENCIES = ['pg', 'postgres', 'prisma', 'typeorm', 'sequelize', 'drizzle-orm', 'knex'];
const TESTING_DEPENDENCIES = ['jest', 'vitest', 'mocha', 'jasmine', '@playwright/test', 'cypress', '@testing-library/react'];
const REACT_NATIVE_DEPENDENCIES = ['react-native', 'expo', '@expo/cli', '@react-native-community/cli'];
const DURAONE_SCAN_IGNORE_DIRS = new Set([
  '.cache',
  '.claude',
  '.codex',
  '.git',
  'build',
  'coverage',
  'dist',
  'node_modules',
]);
const DURAONE_SCAN_MAX_DEPTH = 3;

function collectDependencySet(packageJson) {
  const dependencies = packageJson?.dependencies ?? {};
  const devDependencies = packageJson?.devDependencies ?? {};
  return new Set([...Object.keys(dependencies), ...Object.keys(devDependencies)]);
}

function collectDependencySignals(dependencySet, names) {
  return names.filter((name) => dependencySet.has(name));
}

function detectTypeScriptFromPackageJson(packageJson, dependencySet) {
  // explicit typescript dep or ts-specific config in scripts
  if (dependencySet.has('typescript')) return true;
  const scripts = packageJson?.scripts ?? {};
  return Object.values(scripts).some((s) => typeof s === 'string' && (s.includes('tsc') || s.includes('ts-node')));
}

async function detectNuxt(projectRoot) {
  // nuxt.config.ts/js is the canonical marker; also check .nuxt build dir
  const [hasConfigTs, hasConfigJs, hasNuxtDir] = await Promise.all([
    pathExists(path.join(projectRoot, 'nuxt.config.ts')),
    pathExists(path.join(projectRoot, 'nuxt.config.js')),
    pathExists(path.join(projectRoot, '.nuxt')),
  ]);
  return hasConfigTs || hasConfigJs || hasNuxtDir;
}

async function detectFlutter(projectRoot) {
  // Flutter projects always have pubspec.yaml with a flutter dependency
  const pubspecPath = path.join(projectRoot, 'pubspec.yaml');
  if (!(await pathExists(pubspecPath))) return false;
  // Confirm it's actually a Flutter project (not just plain Dart)
  const [hasMainDart, hasAndroid, hasIos] = await Promise.all([
    pathExists(path.join(projectRoot, 'lib', 'main.dart')),
    pathExists(path.join(projectRoot, 'android')),
    pathExists(path.join(projectRoot, 'ios')),
  ]);
  return hasMainDart || hasAndroid || hasIos;
}

async function detectMonorepo(projectRoot, packageJson) {
  // yarn/npm workspaces, lerna, nx, turborepo, pnpm-workspace
  if (Array.isArray(packageJson?.workspaces) && packageJson.workspaces.length > 0) return true;
  if (typeof packageJson?.workspaces === 'object' && Array.isArray(packageJson.workspaces?.packages) && packageJson.workspaces.packages.length > 0) return true;
  const markers = ['lerna.json', 'nx.json', 'pnpm-workspace.yaml', 'turbo.json'];
  const checks = await Promise.all(markers.map((f) => pathExists(path.join(projectRoot, f))));
  return checks.some(Boolean);
}

function pushUnique(target, value) {
  if (!target.includes(value)) {
    target.push(value);
  }
}

async function safeReadDir(dirPath) {
  try {
    return await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }
}

async function detectDuraOne(projectRoot) {
  const signals = [];

  async function scanCandidateParents(currentAbsDir, currentRelDir = '', depth = 0) {
    const entries = await safeReadDir(currentAbsDir);
    const directoryNames = new Set(
      entries
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name),
    );
    const prefix = currentRelDir ? `${currentRelDir}/` : '';

    if (directoryNames.has('FE_DuraOne')) pushUnique(signals, `${prefix}FE_DuraOne`);
    if (directoryNames.has('BE_DuraOne')) pushUnique(signals, `${prefix}BE_DuraOne`);
    if (directoryNames.has('SQL')) {
      const hasSqlRoot = await pathExists(path.join(currentAbsDir, 'SQL', 'duraone'));
      if (hasSqlRoot) {
        pushUnique(signals, `${prefix}SQL/duraone`);
      }
    }

    if (depth >= DURAONE_SCAN_MAX_DEPTH) {
      return;
    }

    const childDirs = entries.filter((entry) => (
      entry.isDirectory()
      && !DURAONE_SCAN_IGNORE_DIRS.has(entry.name)
      && entry.name !== 'FE_DuraOne'
      && entry.name !== 'BE_DuraOne'
      && entry.name !== 'SQL'
    ));

    await Promise.all(
      childDirs.map((entry) => scanCandidateParents(
        path.join(currentAbsDir, entry.name),
        currentRelDir ? `${currentRelDir}/${entry.name}` : entry.name,
        depth + 1,
      )),
    );
  }

  await scanCandidateParents(projectRoot);

  return signals;
}

export async function detectStack(projectRoot) {
  const packageJsonPath = path.join(projectRoot, 'package.json');
  // A corrupt package.json must degrade to the core pack — the same precedent
  // detectProjectContext follows — not crash install/routing with a SyntaxError.
  const packageJson = await readJsonIfExists(packageJsonPath).catch(() => null);
  const dependencySet = collectDependencySet(packageJson);

  const frontendSignals = collectDependencySignals(dependencySet, FRONTEND_DEPENDENCIES);
  const backendApiSignals = collectDependencySignals(dependencySet, BACKEND_API_DEPENDENCIES);
  const postgresSignals = collectDependencySignals(dependencySet, POSTGRES_DEPENDENCIES);
  const testingSignals = collectDependencySignals(dependencySet, TESTING_DEPENDENCIES);
  const reactNativeSignals = collectDependencySignals(dependencySet, REACT_NATIVE_DEPENDENCIES);

  // Run all file-system checks in parallel
  const [
    hasPrismaSchema,
    hasSrcPages,
    hasSrcApi,
    hasTsConfig,
    hasDockerfile,
    hasDockerCompose,
    hasGitDir,
    isMonorepo,
    isFlutter,
    isNuxt,
    duraoneSignals,
  ] = await Promise.all([
    pathExists(path.join(projectRoot, 'prisma', 'schema.prisma')),
    pathExists(path.join(projectRoot, 'src', 'pages')),
    pathExists(path.join(projectRoot, 'src', 'api')),
    pathExists(path.join(projectRoot, 'tsconfig.json')),
    pathExists(path.join(projectRoot, 'Dockerfile')),
    pathExists(path.join(projectRoot, 'docker-compose.yml')).then(
      (a) => a || pathExists(path.join(projectRoot, 'docker-compose.yaml')),
    ),
    pathExists(path.join(projectRoot, '.git')),
    detectMonorepo(projectRoot, packageJson),
    detectFlutter(projectRoot),
    detectNuxt(projectRoot),
    detectDuraOne(projectRoot),
  ]);

  if (hasPrismaSchema) postgresSignals.push('prisma/schema.prisma');
  if (hasSrcPages) frontendSignals.push('src/pages');
  if (hasSrcApi) backendApiSignals.push('src/api');
  if (isNuxt) frontendSignals.push('nuxt');

  const isTypeScript = hasTsConfig || detectTypeScriptFromPackageJson(packageJson, dependencySet);

  const flags = {
    frontend: frontendSignals.length > 0,
    backendApi: backendApiSignals.length > 0,
    postgres: postgresSignals.length > 0,
    typescript: isTypeScript,
    testing: testingSignals.length > 0,
    nuxt: isNuxt,
    next: dependencySet.has('next'),
    flutter: isFlutter,
    reactNative: reactNativeSignals.length > 0,
    duraone: duraoneSignals.length > 0,
    docker: hasDockerfile || hasDockerCompose,
    monorepo: isMonorepo,
    git: hasGitDir,
  };

  const detectedPacks = ['core'];
  if (flags.frontend) detectedPacks.push('frontend');
  if (flags.backendApi) detectedPacks.push('backend-api');
  if (flags.postgres) detectedPacks.push('postgres');
  if (flags.duraone) detectedPacks.push('duraone');

  return {
    detectedPacks,
    flags,
    signals: {
      frontend: frontendSignals,
      backendApi: backendApiSignals,
      postgres: postgresSignals,
      testing: testingSignals,
      reactNative: reactNativeSignals,
      duraone: duraoneSignals,
    },
  };
}
