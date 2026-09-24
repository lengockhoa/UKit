#!/usr/bin/env node
import { initSkillAudit, recordAuditEntry, statusSkillAudit } from '../../src/skill/auditSkill.js';

const USAGE = 'Usage: yarn skill:audit <init|status|record> <skill-name>';

async function main() {
  const [command, skillName, ...extra] = process.argv.slice(2);
  const rootDir = process.cwd();

  if (!command || !skillName) {
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  if (extra.length > 0) {
    throw new Error(`unexpected argument: ${extra[0]}. ${USAGE}`);
  }

  if (command === 'init') {
    const result = await initSkillAudit({ rootDir, skillName });
    console.log(`[skill:audit init] ${skillName}`);
    console.log(`dir: ${result.auditDir}`);
    console.log(`copied: ${result.copied.join(', ') || 'none'}`);
    console.log(`skipped (already present): ${result.skipped.join(', ') || 'none'}`);
    return;
  }

  if (command === 'status') {
    const result = await statusSkillAudit({ rootDir, skillName });
    console.log(`[skill:audit status] ${skillName}`);
    console.log(`entries: ${result.entryCount}`);
    console.log(`latest: ${result.latest ? JSON.stringify(result.latest) : 'none'}`);
    console.log(`open rationalizations: ${result.openRationalizations.length}`);
    return;
  }

  if (command === 'record') {
    const stdinRaw = await readStdin();
    let entry;
    try {
      entry = JSON.parse(stdinRaw);
    } catch (error) {
      throw new Error(`skill:audit record expects a JSON entry on stdin: ${error.message}`);
    }
    const record = await recordAuditEntry({ rootDir, skillName, entry });
    console.log(`[skill:audit record] ${skillName}`);
    console.log(JSON.stringify(record, null, 2));
    return;
  }

  console.error(`Unknown command: ${command}. ${USAGE}`);
  process.exitCode = 1;
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

try {
  await main();
} catch (error) {
  console.error(error && error.message ? error.message : error);
  process.exit(1);
}
