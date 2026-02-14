import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { detectProviders } from '../../src/context/detectProviders.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-test-providers-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
  // Clean runtime env keys we may have set
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.CLAUDE_API_KEY;
  delete process.env.OPENAI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
});

describe('detectProviders', () => {
  it('returns all false when no env files and no runtime keys', async () => {
    const result = await detectProviders(tmpDir);
    expect(result.providers.claude.supported).toBe(false);
    expect(result.providers.openai.supported).toBe(false);
    expect(result.providers.gemini.supported).toBe(false);
    expect(result.allSupported).toBe(false);
  });

  it('detects Claude from .env with ANTHROPIC_API_KEY', async () => {
    await fs.writeFile(path.join(tmpDir, '.env'), 'ANTHROPIC_API_KEY=sk-test-123\n');
    const result = await detectProviders(tmpDir);
    expect(result.providers.claude.supported).toBe(true);
  });

  it('detects Claude from .env with CLAUDE_API_KEY', async () => {
    await fs.writeFile(path.join(tmpDir, '.env'), 'CLAUDE_API_KEY=sk-test-123\n');
    const result = await detectProviders(tmpDir);
    expect(result.providers.claude.supported).toBe(true);
  });

  it('detects OpenAI from .env', async () => {
    await fs.writeFile(path.join(tmpDir, '.env'), 'OPENAI_API_KEY=sk-test-123\n');
    const result = await detectProviders(tmpDir);
    expect(result.providers.openai.supported).toBe(true);
  });

  it('detects Gemini from .env with GEMINI_API_KEY', async () => {
    await fs.writeFile(path.join(tmpDir, '.env'), 'GEMINI_API_KEY=AIza-test\n');
    const result = await detectProviders(tmpDir);
    expect(result.providers.gemini.supported).toBe(true);
  });

  it('detects Gemini from .env with GOOGLE_API_KEY', async () => {
    await fs.writeFile(path.join(tmpDir, '.env'), 'GOOGLE_API_KEY=AIza-test\n');
    const result = await detectProviders(tmpDir);
    expect(result.providers.gemini.supported).toBe(true);
  });

  it('detects from .env.example', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.env.example'),
      'ANTHROPIC_API_KEY=your-key-here\nOPENAI_API_KEY=your-key-here\n',
    );
    const result = await detectProviders(tmpDir);
    expect(result.providers.claude.supported).toBe(true);
    expect(result.providers.openai.supported).toBe(true);
  });

  it('sets allSupported when all three providers present', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.env'),
      'ANTHROPIC_API_KEY=sk-1\nOPENAI_API_KEY=sk-2\nGEMINI_API_KEY=sk-3\n',
    );
    const result = await detectProviders(tmpDir);
    expect(result.allSupported).toBe(true);
  });

  it('ignores empty values', async () => {
    await fs.writeFile(path.join(tmpDir, '.env'), 'ANTHROPIC_API_KEY=\n');
    const result = await detectProviders(tmpDir);
    expect(result.providers.claude.supported).toBe(false);
  });

  it('ignores comment lines', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.env'),
      '# ANTHROPIC_API_KEY=sk-real-key\n',
    );
    const result = await detectProviders(tmpDir);
    expect(result.providers.claude.supported).toBe(false);
  });

  it('handles export prefix', async () => {
    await fs.writeFile(path.join(tmpDir, '.env'), 'export OPENAI_API_KEY=sk-test\n');
    const result = await detectProviders(tmpDir);
    expect(result.providers.openai.supported).toBe(true);
  });

  it('handles quoted values', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.env'),
      'ANTHROPIC_API_KEY="sk-test-quoted"\n',
    );
    const result = await detectProviders(tmpDir);
    expect(result.providers.claude.supported).toBe(true);
  });

  it('ignores quoted empty values', async () => {
    await fs.writeFile(path.join(tmpDir, '.env'), "ANTHROPIC_API_KEY=''\n");
    const result = await detectProviders(tmpDir);
    expect(result.providers.claude.supported).toBe(false);
  });

  it('detects from runtime environment variables', async () => {
    process.env.ANTHROPIC_API_KEY = 'sk-runtime';
    const result = await detectProviders(tmpDir);
    expect(result.providers.claude.supported).toBe(true);
  });

  it('handles inline comments after values', async () => {
    await fs.writeFile(
      path.join(tmpDir, '.env'),
      'OPENAI_API_KEY=sk-test # this is the key\n',
    );
    const result = await detectProviders(tmpDir);
    expect(result.providers.openai.supported).toBe(true);
  });
});
