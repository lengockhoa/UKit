#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';

function parseArgs(argv) {
  return {
    dryRun: argv.includes('--dry-run'),
    quiet: argv.includes('--quiet'),
  };
}

async function readJson(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function writeJson(filePath, value) {
  await fs.writeFile(filePath, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

async function main() {
  const { dryRun, quiet } = parseArgs(process.argv.slice(2));
  const rootDir = process.cwd();
  const settingsLocalPath = path.join(rootDir, '.claude', 'settings.local.json');
  const usagePath = path.join(rootDir, '.claude', 'ukit', 'permission-usage.json');
  const auditPath = path.join(rootDir, '.claude', 'ukit', 'permission-audit.log');

  const settings = await readJson(settingsLocalPath, {});
  const usage = await readJson(usagePath, {});

  const managedRules = Object.keys(usage?.managedRules || {});
  const allow = Array.isArray(settings?.permissions?.allow) ? settings.permissions.allow : [];

  const removedRules = allow.filter((rule) => managedRules.includes(rule));
  if (managedRules.length === 0) {
    if (!quiet) {
      console.log('[UKit] No managed auto-permission rules to reset.');
    }
    return;
  }

  if (!dryRun) {
    settings.permissions = settings.permissions && typeof settings.permissions === 'object' ? settings.permissions : {};
    settings.permissions.allow = allow.filter((rule) => !managedRules.includes(rule));
    await fs.mkdir(path.dirname(settingsLocalPath), { recursive: true });
    await writeJson(settingsLocalPath, settings);

    usage.managedRules = {};
    usage.lastResetAt = new Date().toISOString();
    await fs.mkdir(path.dirname(usagePath), { recursive: true });
    await writeJson(usagePath, usage);

    const lines = removedRules
      .map((rule) => JSON.stringify({ ts: new Date().toISOString(), event: 'manual_reset', rule }))
      .join('\n');
    await fs.mkdir(path.dirname(auditPath), { recursive: true });
    await fs.appendFile(auditPath, lines + '\n', 'utf8');
  }

  if (!quiet) {
    const mode = dryRun ? 'Would remove' : 'Removed';
    console.log(`[UKit] ${mode} ${managedRules.length} managed auto-permission rule(s).`);
    for (const rule of removedRules) {
      console.log(`- ${rule}`);
    }
  }
}

main().catch((error) => {
  console.error('[UKit] Failed to reset auto permissions:', error?.message || String(error));
  process.exitCode = 1;
});
