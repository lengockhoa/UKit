// TASK-015 fix round 1 (R4.5 review) test fixture.
//
// Models a stalled project filesystem: every SYNCHRONOUS fs call made by hook
// source busy-waits for SLOW_SYNC_FS_MS before running. A blocking call parks
// the event loop for its whole duration, so the hook's unref'd self-deadline
// timer cannot fire — the C19 hang class the review finding describes. The
// awaited fs/promises equivalents never touch the blocking path and stay fast,
// which is exactly the difference the regression asserts.
//
// Node's own internals are excluded: the ESM/CJS module loader reads files with
// readFileSync under `node:internal/...`, and blocking there is a platform
// property no hook can fix. Only call sites in hook source are slowed.
'use strict';

const fs = require('fs');

const DELAY_MS = Number(process.env.SLOW_SYNC_FS_MS || 0);
const PROJECT_ROOT = process.env.SLOW_SYNC_FS_ROOT || '';
if (DELAY_MS > 0 && PROJECT_ROOT) {
  // Limit the stall to project-derived paths. Node's own ESM/CJS loader also
  // calls readFileSync while starting the hook; slowing those internal module
  // reads would test the runtime rather than the hook's hot path. Every finding
  // under review targets a path in PROJECT_ROOT (state/progress/gateway,
  // extractor, or a prompt-derived local path), so this is a faithful fault
  // injection with no loader noise.
  const isProjectPath = (value) => {
    if (typeof value !== 'string') return false;
    return value === PROJECT_ROOT || value.startsWith(`${PROJECT_ROOT}/`);
  };
  const isTelemetryPath = (value) => (
    typeof value === 'string'
      && value.startsWith(`${PROJECT_ROOT}/.ukit/storage/cache/hook-latency/`)
  );
  const SYNC_FNS = [
    'readFileSync', 'writeFileSync', 'existsSync', 'statSync', 'lstatSync',
    'readdirSync', 'accessSync', 'mkdirSync', 'renameSync', 'rmSync',
    'unlinkSync', 'copyFileSync', 'openSync', 'utimesSync', 'chmodSync',
  ];
  for (const name of SYNC_FNS) {
    const original = fs[name];
    if (typeof original !== 'function') continue;
    fs[name] = function slowedSyncFsCall(...args) {
      if (args.some((value) => isProjectPath(value) && !isTelemetryPath(value))) {
        const end = Date.now() + DELAY_MS;
        while (Date.now() < end) {} // eslint-disable-line no-empty
      }
      return original.apply(this, args);
    };
  }
}

module.exports = {};
