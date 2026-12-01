'use strict';
// UKit tech-intel watchdog (preloaded with `node --require`). When the launcher process that
// spawned this provider disappears (even via SIGKILL), kill the whole process group so the
// provider and any grandchildren never outlive it. Child is spawned detached => pid == pgid.
const original = process.ppid;
function launcherGone() {
  if (process.ppid !== original) return true;
  try { process.kill(original, 0); return false; } catch (e) { return e && e.code === 'ESRCH'; }
}
const timer = setInterval(() => {
  if (!launcherGone()) return;
  try { process.kill(-process.pid, 'SIGKILL'); } catch { /* not a group leader */ }
  try { process.kill(process.pid, 'SIGKILL'); } catch { /* gone */ }
}, 500);
timer.unref();
