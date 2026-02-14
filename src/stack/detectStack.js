import fs from 'node:fs/promises';
import path from 'node:path';

const FRONTEND_DEPENDENCIES = ['react', 'vue', 'nuxt', 'next', 'svelte', '@angular/core', 'vite'];
const BACKEND_API_DEPENDENCIES = ['express', 'fastify', '@nestjs/core', 'koa', 'hapi', 'hono'];
const POSTGRES_DEPENDENCIES = ['pg', 'postgres', 'prisma', 'typeorm', 'sequelize', 'drizzle-orm', 'knex'];

async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function readJsonIfExists(filePath) {
  if (!(await pathExists(filePath))) {
    return null;
  }

  const raw = await fs.readFile(filePath, 'utf8');
  return JSON.parse(raw);
}

function collectDependencySet(packageJson) {
  const dependencies = packageJson?.dependencies ?? {};
  const devDependencies = packageJson?.devDependencies ?? {};
  return new Set([...Object.keys(dependencies), ...Object.keys(devDependencies)]);
}

function collectDependencySignals(dependencySet, names) {
  return names.filter((name) => dependencySet.has(name));
}

export async function detectStack(projectRoot) {
  const packageJsonPath = path.join(projectRoot, 'package.json');
  const packageJson = await readJsonIfExists(packageJsonPath);
  const dependencySet = collectDependencySet(packageJson);

  const frontendSignals = collectDependencySignals(dependencySet, FRONTEND_DEPENDENCIES);
  const backendApiSignals = collectDependencySignals(dependencySet, BACKEND_API_DEPENDENCIES);
  const postgresSignals = collectDependencySignals(dependencySet, POSTGRES_DEPENDENCIES);

  if (await pathExists(path.join(projectRoot, 'prisma', 'schema.prisma'))) {
    postgresSignals.push('prisma/schema.prisma');
  }

  if (await pathExists(path.join(projectRoot, 'src', 'pages'))) {
    frontendSignals.push('src/pages');
  }

  if (await pathExists(path.join(projectRoot, 'src', 'api'))) {
    backendApiSignals.push('src/api');
  }

  const flags = {
    frontend: frontendSignals.length > 0,
    backendApi: backendApiSignals.length > 0,
    postgres: postgresSignals.length > 0,
  };

  const detectedPacks = ['core'];
  if (flags.frontend) {
    detectedPacks.push('frontend');
  }
  if (flags.backendApi) {
    detectedPacks.push('backend-api');
  }
  if (flags.postgres) {
    detectedPacks.push('postgres');
  }

  return {
    detectedPacks,
    flags,
    signals: {
      frontend: frontendSignals,
      backendApi: backendApiSignals,
      postgres: postgresSignals,
    },
  };
}
