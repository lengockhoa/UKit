// Reads the release gates out of the two places that define them: the verifier's step list and the CI workflows.
import fs from 'node:fs';
import path from 'node:path';

const block = (lines, i) => {
  const inline = lines[i].replace(/^\s*(?:- )?run:\s*/, '');
  if (!/^[|>]/.test(inline)) return [inline.trim()];
  const depth = lines[i].search(/\S/); const out = [];
  for (let k = i + 1; k < lines.length && (!lines[k].trim() || lines[k].search(/\S/) > depth); k++) if (lines[k].trim()) out.push(lines[k].trim());
  return out;
};
/** Matrix cells and check commands of one workflow, without comments or step order. */
export function workflowGates(text) {
  const lines = text.split(/\r?\n/).filter((l) => !/^\s*#/.test(l));
  const cells = [...text.matchAll(/^\s+(?:os|key): \[([^\]]+)\]/gm)].flatMap((m) => m[1].split(',').map((s) => s.trim()));
  const checks = lines.flatMap((l, i) => (/^\s*(?:- )?run:\s*\S/.test(l) ? block(lines, i) : [])).filter((l) => /\b(?:vitest run|test:artifact|docs:render:check|assert-native-ran|user-layer-guard|npm pack|real-v3-upgrade|cargo (?:fmt|clippy|test|build|zigbuild)|--version|handshake)\b|^tests\//.test(l));
  return { cells: [...new Set(cells)].sort(), checks: [...new Set(checks)].sort() };
}
export const WORKFLOWS = ['cross-platform-ci', 'native-prebuilds', 'native-rust-ci'];
export const readGates = (steps, read) => ({
  steps: steps.map((s) => ({ label: s.label, run: [s.command, ...s.args.map((a) => (path.isAbsolute(a) ? '<cache>' : a))].join(' ') })),
  platforms: Object.fromEntries(WORKFLOWS.map((w) => [w, workflowGates(read(`.github/workflows/${w}.yml`))])),
});
export const readFrom = (root) => (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
/** Every gate the baseline had that the current tree no longer has. */
export function dropped(base, now) {
  const have = new Set(now.steps.map((s) => s.run));
  return [
    ...base.steps.filter((s) => !have.has(s.run)).map((s) => `step: ${s.label}`),
    ...Object.entries(base.platforms).flatMap(([w, g]) => ['cells', 'checks'].flatMap((k) => g[k].filter((x) => !now.platforms[w][k].includes(x)).map((x) => `${w} ${k}: ${x}`))),
  ];
}
