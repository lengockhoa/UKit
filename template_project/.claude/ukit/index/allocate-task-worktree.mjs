#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { allocateTaskWorktree } from '../runtime/worktree-allocation.mjs';

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const [root, taskId, ...extra] = process.argv.slice(2);
  if (!root || !taskId || extra.length) {
    console.error('Usage: node allocate-task-worktree.mjs <project-root> <TASK-id>');
    process.exitCode = 2;
  } else {
    try { console.log(JSON.stringify(await allocateTaskWorktree(root, taskId), null, 2)); }
    catch (error) { console.error(`Allocation refused: ${error.message}`); process.exitCode = 2; }
  }
}
