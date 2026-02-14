import fs from 'node:fs/promises';
import YAML from 'yaml';
import { validateManifest } from './validateManifest.js';

export async function loadManifest(manifestPath) {
  const raw = await fs.readFile(manifestPath, 'utf8');

  let parsed;
  try {
    parsed = YAML.parse(raw);
  } catch (error) {
    throw new Error(`Failed to parse manifest YAML: ${error.message}`);
  }

  const validation = validateManifest(parsed);
  if (!validation.valid) {
    const issues = validation.errors.map((error) => `- ${error}`).join('\n');
    throw new Error(`Manifest validation failed:\n${issues}`);
  }

  return parsed;
}
