import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { detectStack } from '../../src/stack/detectStack.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-stack-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function writePackageJson(data) {
  await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify(data));
}

describe('detectStack — pack detection', () => {
  it('returns only core pack when no package.json exists', async () => {
    const result = await detectStack(tmpDir);
    expect(result.detectedPacks).toEqual(['core']);
    expect(result.flags.frontend).toBe(false);
    expect(result.flags.backendApi).toBe(false);
    expect(result.flags.postgres).toBe(false);
  });

  it('detects frontend pack from vue dependency', async () => {
    await writePackageJson({ dependencies: { vue: '^2.7.0' } });
    const result = await detectStack(tmpDir);
    expect(result.detectedPacks).toContain('frontend');
    expect(result.flags.frontend).toBe(true);
  });

  it('detects frontend pack from react dependency', async () => {
    await writePackageJson({ dependencies: { react: '^18.0.0' } });
    const result = await detectStack(tmpDir);
    expect(result.detectedPacks).toContain('frontend');
  });

  it('detects backend-api pack from express dependency', async () => {
    await writePackageJson({ dependencies: { express: '^5.0.0' } });
    const result = await detectStack(tmpDir);
    expect(result.detectedPacks).toContain('backend-api');
    expect(result.flags.backendApi).toBe(true);
  });

  it('detects backend-api pack from fastify dependency', async () => {
    await writePackageJson({ dependencies: { fastify: '^4.0.0' } });
    const result = await detectStack(tmpDir);
    expect(result.detectedPacks).toContain('backend-api');
  });

  it('detects postgres pack from pg dependency', async () => {
    await writePackageJson({ dependencies: { pg: '^8.0.0' } });
    const result = await detectStack(tmpDir);
    expect(result.detectedPacks).toContain('postgres');
    expect(result.flags.postgres).toBe(true);
  });

  it('detects postgres pack from prisma dependency', async () => {
    await writePackageJson({ dependencies: { prisma: '^5.0.0' } });
    const result = await detectStack(tmpDir);
    expect(result.detectedPacks).toContain('postgres');
  });

  it('detects all three packs from combined dependencies', async () => {
    await writePackageJson({
      dependencies: { vue: '^2.7.0', express: '^5.0.0', pg: '^8.0.0' },
    });
    const result = await detectStack(tmpDir);
    expect(result.detectedPacks).toContain('core');
    expect(result.detectedPacks).toContain('frontend');
    expect(result.detectedPacks).toContain('backend-api');
    expect(result.detectedPacks).toContain('postgres');
  });

  it('detects dependencies in devDependencies too', async () => {
    await writePackageJson({ devDependencies: { vue: '^2.7.0' } });
    const result = await detectStack(tmpDir);
    expect(result.detectedPacks).toContain('frontend');
  });

  it('detects the duraone pack from top-level FE_DuraOne markers', async () => {
    await writePackageJson({
      name: 'duraone-demo',
      dependencies: { nuxt: '^3.0.0', pg: '^8.0.0' },
    });
    await fs.mkdir(path.join(tmpDir, 'FE_DuraOne', 'src', 'composables'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'FE_DuraOne', 'src', 'composables', 'useAgreement.js'),
      'export function useAgreement() { return true; }\n',
    );

    const result = await detectStack(tmpDir);

    expect(result.detectedPacks).toContain('duraone');
    expect(result.flags.duraone).toBe(true);
    expect(result.signals.duraone).toContain('FE_DuraOne');
  });

  it('detects the duraone pack from nested SQL/duraone markers', async () => {
    await fs.mkdir(path.join(tmpDir, 'mainapp', 'SQL', 'duraone', 'qas', 'view'), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(tmpDir, 'mainapp', 'SQL', 'duraone', 'qas', 'view', 'v_agreement.sql'),
      'select 1;\n',
    );

    const result = await detectStack(tmpDir);

    expect(result.detectedPacks).toContain('duraone');
    expect(result.flags.duraone).toBe(true);
    expect(result.signals.duraone).toContain('mainapp/SQL/duraone');
  });

  it('detects the duraone pack from monorepo-nested FE_DuraOne markers up to three levels deep', async () => {
    await fs.mkdir(path.join(tmpDir, 'apps', 'web', 'FE_DuraOne', 'src', 'composables'), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(tmpDir, 'apps', 'web', 'FE_DuraOne', 'src', 'composables', 'useAgreement.js'),
      'export function useAgreement() { return true; }\n',
    );

    const result = await detectStack(tmpDir);

    expect(result.detectedPacks).toContain('duraone');
    expect(result.flags.duraone).toBe(true);
    expect(result.signals.duraone).toContain('apps/web/FE_DuraOne');
  });
});

describe('detectStack — flag detection', () => {
  it('detects typescript via tsconfig.json', async () => {
    await fs.writeFile(path.join(tmpDir, 'tsconfig.json'), '{}');
    const result = await detectStack(tmpDir);
    expect(result.flags.typescript).toBe(true);
  });

  it('detects typescript via typescript dependency', async () => {
    await writePackageJson({ devDependencies: { typescript: '^5.0.0' } });
    const result = await detectStack(tmpDir);
    expect(result.flags.typescript).toBe(true);
  });

  it('detects docker via Dockerfile', async () => {
    await fs.writeFile(path.join(tmpDir, 'Dockerfile'), 'FROM node:20');
    const result = await detectStack(tmpDir);
    expect(result.flags.docker).toBe(true);
  });

  it('detects docker via docker-compose.yml', async () => {
    await fs.writeFile(path.join(tmpDir, 'docker-compose.yml'), 'version: "3"');
    const result = await detectStack(tmpDir);
    expect(result.flags.docker).toBe(true);
  });

  it('detects git via .git directory', async () => {
    await fs.mkdir(path.join(tmpDir, '.git'));
    const result = await detectStack(tmpDir);
    expect(result.flags.git).toBe(true);
  });

  it('flags.git is false when no .git directory', async () => {
    const result = await detectStack(tmpDir);
    expect(result.flags.git).toBe(false);
  });

  it('detects testing from vitest devDependency', async () => {
    await writePackageJson({ devDependencies: { vitest: '^2.0.0' } });
    const result = await detectStack(tmpDir);
    expect(result.flags.testing).toBe(true);
  });

  it('detects monorepo from workspaces array in package.json', async () => {
    await writePackageJson({ workspaces: ['packages/*'] });
    const result = await detectStack(tmpDir);
    expect(result.flags.monorepo).toBe(true);
  });

  it('detects monorepo from lerna.json', async () => {
    await fs.writeFile(path.join(tmpDir, 'lerna.json'), '{}');
    const result = await detectStack(tmpDir);
    expect(result.flags.monorepo).toBe(true);
  });

  it('detects nuxt from nuxt.config.ts', async () => {
    await fs.writeFile(path.join(tmpDir, 'nuxt.config.ts'), 'export default {}');
    const result = await detectStack(tmpDir);
    expect(result.flags.nuxt).toBe(true);
    expect(result.flags.frontend).toBe(true); // nuxt adds frontend signal
  });

  it('detects nuxt from .nuxt directory', async () => {
    await fs.mkdir(path.join(tmpDir, '.nuxt'));
    const result = await detectStack(tmpDir);
    expect(result.flags.nuxt).toBe(true);
  });

  it('detects postgres from prisma/schema.prisma file', async () => {
    await fs.mkdir(path.join(tmpDir, 'prisma'));
    await fs.writeFile(path.join(tmpDir, 'prisma', 'schema.prisma'), 'datasource db {}');
    const result = await detectStack(tmpDir);
    expect(result.flags.postgres).toBe(true);
    expect(result.detectedPacks).toContain('postgres');
  });

  it('detects frontend signal from src/pages directory', async () => {
    await fs.mkdir(path.join(tmpDir, 'src', 'pages'), { recursive: true });
    const result = await detectStack(tmpDir);
    expect(result.flags.frontend).toBe(true);
  });

  it('detects backend-api signal from src/api directory', async () => {
    await fs.mkdir(path.join(tmpDir, 'src', 'api'), { recursive: true });
    const result = await detectStack(tmpDir);
    expect(result.flags.backendApi).toBe(true);
  });
});

describe('detectStack — signals', () => {
  it('returns matched signal names in signals object', async () => {
    await writePackageJson({ dependencies: { vue: '^2.7.0', pg: '^8.0.0' } });
    const result = await detectStack(tmpDir);
    expect(result.signals.frontend).toContain('vue');
    expect(result.signals.postgres).toContain('pg');
    expect(result.signals.backendApi).toHaveLength(0);
  });
});
