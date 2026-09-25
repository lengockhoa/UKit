// TASK-008 fixture: simulates a non-EEXIST, non-transient kernel failure (EIO)
// on the FIRST lock-acquire `mkdir` attempt only. auto-prune-bash's old inline
// lock ran its settings/usage mutation UNLOCKED on exactly this class of error;
// the shared withAsyncLock contract must fail closed (no callback) instead.
//
// Only a bare `.lock` acquire is primed — recursive `mkdir -p` parent creation
// and every later attempt pass through, so a real fix still acquires the lock
// while the buggy path runs its mutation with no lock held.
'use strict';
const fsp = require('node:fs').promises;
const origMkdir = fsp.mkdir.bind(fsp);
let primed = true;
fsp.mkdir = function mkdir(target, options) {
  if (
    primed &&
    !options?.recursive &&
    typeof target === 'string' &&
    target.endsWith('.lock')
  ) {
    primed = false;
    const error = new Error('synthetic EIO on lock acquire');
    error.code = 'EIO';
    return Promise.reject(error);
  }
  return origMkdir(target, options);
};
