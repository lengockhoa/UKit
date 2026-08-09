#!/usr/bin/env node
import { initSkillAudit, recordAuditEntry, statusSkillAudit } from '../../src/skill/auditSkill.js';

const [command, skillName] = process.argv.slice(2);
const rootDir = process.cwd();

if (!command || !skillName) {
  console.error('Usage: yarn skill:audit <init|status|record> <skill-name>');
  process.exitCode = 1;
} else if (command === 'init') {
  const result = await initSkillAudit({ rootDir, skillName });
  console.log(`[skill:audit init] ${skillName}`);
  console.log(`dir: ${result.auditDir}`);
  console.log(`copied: ${result.copied.join(', ') || 'none'}`);
  console.log(`skipped (already present): ${result.skipped.join(', ') || 'none'}`);
} else if (command === 'status') {
  const result = await statusSkillAudit({ rootDir, skillName });
  console.log(`[skill:audit status] ${skillName}`);
  console.log(`entries: ${result.entryCount}`);
  console.log(`latest: ${result.latest ? JSON.stringify(result.latest) : 'none'}`);
  console.log(`open rationalizations: ${result.openRationalizations.length}`);
} else if (command === 'record') {
  const stdinRaw = await readStdin();
  const entry = JSON.parse(stdinRaw);
  const record = await recordAuditEntry({ rootDir, skillName, entry });
  console.log(`[skill:audit record] ${skillName}`);
  console.log(JSON.stringify(record, null, 2));
} else {
  console.error(`Unknown command: ${command}. Usage: yarn skill:audit <init|status|record> <skill-name>`);
  process.exitCode = 1;
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
