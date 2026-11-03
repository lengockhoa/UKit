import fs from 'node:fs';

// File-level evidence only: no timers, per-assertion logs or retained task trees.
// Collection is not execution. Vitest 2 emits running/result updates separately.
export default class ReleaseProgress {
  constructor(output = process.env.UKIT_VERIFY_PROGRESS_FILE) {
    // Vitest supplies a reporter-options object to custom constructors.
    this.output = typeof output === 'string' ? output : process.env.UKIT_VERIFY_PROGRESS_FILE;
    this.startedAt = Date.now();
    this.files = new Map();
    this.lastStarted = null;
    this.lastCompleted = null;
    this.finished = false;
  }

  onInit(ctx) {
    this.ctx = ctx;
  }

  persist() {
    if (!this.output) return;
    const pending = [];
    const active = [];
    for (const [file, state] of this.files) {
      if (state === 'pending') pending.push(file);
      if (state === 'run') active.push(file);
    }
    const snapshot = {
      pid: process.pid, elapsedMs: Date.now() - this.startedAt,
      maxWorkers: this.ctx?.config?.maxWorkers, minWorkers: this.ctx?.config?.minWorkers,
      lastStarted: this.lastStarted, lastCompleted: this.lastCompleted,
      pending, active, finished: this.finished,
    };
    // Same-directory rename avoids a half-written diagnostic on deadline termination.
    // The temp name is per process (a nested vitest inheriting the env var must not share it) and a failed
    // diagnostic write never fails the run it is observing.
    const tmp = `${this.output}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(tmp, `${JSON.stringify(snapshot)}\n`);
      fs.renameSync(tmp, this.output);
    } catch {
      try { fs.rmSync(tmp, { force: true }); } catch { /* best effort */ }
    }
  }

  onPathsCollected(paths = []) {
    for (const file of paths) {
      if (!this.files.has(file)) this.files.set(file, 'pending');
    }
    this.persist();
  }

  onCollected(files = []) {
    for (const file of files) {
      if (!this.files.has(file.filepath)) this.files.set(file.filepath, 'pending');
    }
    this.persist();
  }

  onTaskUpdate(packs) {
    let changed = false;
    for (const [id, result] of packs) {
      const task = this.ctx?.state?.idMap.get(id);
      if (!task?.filepath || !result) continue;
      const file = task.filepath;
      if (this.files.get(file) === result.state) continue;
      this.files.set(file, result.state);
      if (result.state === 'run') this.lastStarted = { file, elapsedMs: Date.now() - this.startedAt };
      if (['pass', 'fail', 'skip', 'todo'].includes(result.state)) {
        this.lastCompleted = { file, state: result.state, durationMs: result.duration, elapsedMs: Date.now() - this.startedAt };
      }
      changed = true;
    }
    if (changed) this.persist();
  }

  onFinished() {
    this.finished = true;
    this.persist();
  }
}
