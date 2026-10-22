// Deterministic external admission probe for the pilot child-cap.
// Counts live child processes across all roles with one semaphore; a child is
// only spawned when active < cap. Independent of any host config.
import { spawn } from "node:child_process";

export async function runWithCap({ cap, jobs }) {
  let active = 0;
  let peak = 0;
  const started = [];
  const queue = [...jobs];
  const results = [];

  async function worker() {
    while (queue.length > 0) {
      if (active >= cap) {
        await new Promise((r) => setTimeout(r, 5));
        continue;
      }
      const job = queue.shift();
      if (!job) return;
      active += 1;
      peak = Math.max(peak, active);
      started.push({ id: job.id, at: performance.now() });
      const code = await new Promise((resolve) => {
        const child = spawn(process.execPath, ["-e", job.script], { stdio: "ignore" });
        child.on("exit", (c) => resolve(c));
      });
      active -= 1;
      results.push({ id: job.id, code });
    }
  }

  const workers = Array.from({ length: cap + 2 }, () => worker());
  await Promise.all(workers);
  return { cap, peak, started: started.length, results };
}
