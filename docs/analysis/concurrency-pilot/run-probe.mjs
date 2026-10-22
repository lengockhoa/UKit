import { runWithCap } from "./semaphore-probe.mjs";
const jobs = Array.from({ length: 12 }, (_, i) => ({ id: `mock-${i}`, script: "setTimeout(()=>{},150)" }));
for (const cap of [2, 4]) {
  const r = await runWithCap({ cap, jobs: jobs.map((j) => ({ ...j })) });
  console.log(JSON.stringify({ cap: r.cap, peak: r.peak, started: r.started, ok: r.peak <= cap && r.started === 12 && r.results.every((x) => x.code === 0) }));
}
