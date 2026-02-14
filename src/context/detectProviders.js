import fs from 'node:fs/promises';
import path from 'node:path';

async function pathExists(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function readFileIfExists(filePath) {
  if (!(await pathExists(filePath))) {
    return '';
  }

  return fs.readFile(filePath, 'utf8');
}

function collectConfiguredEnvKeys(raw) {
  const configuredKeys = new Set();

  for (const line of raw.split(/\r?\n/u)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const exportTrimmed = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const match = exportTrimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/u);

    if (!match) {
      continue;
    }

    const key = match[1];
    const rawValue = match[2];
    const valueWithoutComment = rawValue.split(/\s+#/u)[0].trim();
    const normalizedValue = valueWithoutComment.replace(/^['"]|['"]$/gu, '').trim();

    if (normalizedValue.length > 0) {
      configuredKeys.add(key);
    }
  }

  return configuredKeys;
}

function hasRuntimeKey(key) {
  const value = process.env[key];
  return typeof value === 'string' && value.trim().length > 0;
}

function hasAnyConfiguredKey(keys, envKeys) {
  return keys.some((key) => envKeys.has(key) || hasRuntimeKey(key));
}

export async function detectProviders(projectRoot) {
  const envRaw = await readFileIfExists(path.join(projectRoot, '.env'));
  const envExampleRaw = await readFileIfExists(path.join(projectRoot, '.env.example'));
  const envKeys = collectConfiguredEnvKeys(`${envRaw}\n${envExampleRaw}`);

  const providers = {
    claude: {
      supported: hasAnyConfiguredKey(['ANTHROPIC_API_KEY', 'CLAUDE_API_KEY'], envKeys),
      envKeys: ['ANTHROPIC_API_KEY', 'CLAUDE_API_KEY'],
    },
    openai: {
      supported: hasAnyConfiguredKey(['OPENAI_API_KEY'], envKeys),
      envKeys: ['OPENAI_API_KEY'],
    },
    gemini: {
      supported: hasAnyConfiguredKey(['GEMINI_API_KEY', 'GOOGLE_API_KEY'], envKeys),
      envKeys: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
    },
  };

  const allSupported = providers.claude.supported && providers.openai.supported && providers.gemini.supported;

  return {
    providers,
    allSupported,
  };
}
