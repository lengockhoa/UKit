// Shared helpers for the batch-25 lane E tests: drive the real `ukit mission` CLI in-process in a temp project and read the
// mission event journal back (the only place the command, owner and resulting status may live).
import fs from 'node:fs';
import path from 'node:path';
import { mkRoot, cleanRoots } from '../../mission/_wp3-helpers.js';
import { readActive, readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

export { mkRoot, cleanRoots };

// cliAs(root, sessionKey) -> async (...argv) => {out, code}; the CLI prints through the injected log and sets process.exitCode.
export const cliAs = (root, sessionKey = 'A') => async (...argv) => {
  const lines = []; const prev = process.exitCode; process.exitCode = 0;
  await runMission({ projectRoot: root, argv, log: (l) => lines.push(String(l)), sessionKey });
  const code = Number(process.exitCode) || 0; process.exitCode = prev;
  return { out: lines.join('\n'), code };
};
export const missionOf = (root) => readActive(root).activeMissionId;
export const events = (root, kind) => readEvents(root, missionOf(root)).filter((e) => (kind instanceof RegExp ? kind.test(e.kind) : !kind || e.kind === kind));
// The command receipts of one session, in journal order.
export const receipts = (root, sessionKey) => events(root, 'cli.command').filter((e) => !sessionKey || e.sessionKey === sessionKey);
export const receiptFor = (root, sessionKey, commandRe) => receipts(root, sessionKey).filter((e) => commandRe.test(e.data.command));
export const writeJson = (root, name, obj) => { fs.writeFileSync(path.join(root, name), JSON.stringify(obj)); return name; };
export const WORK = 'implement the export feature in src/export.js. Also add the import dialog in src/import.js';
