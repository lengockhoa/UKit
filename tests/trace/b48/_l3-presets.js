// Readers for the committed presets capture and one drive of the shipped dispatch step. No assertions here.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { load } from './_l3-drive.js';
import { setup } from '../../mission/_wp3-helpers.js';
import { dispatchStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { readEventsOfKinds } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

export const cap = load('presets-live'); export const exp = load('presets-live-expect');
export const up = cap.runs.up5; export const base = cap.runs.base;
export const ph = (label, run = up) => run.phases.find((p) => p.label === label);
export const ev = (kind, run = up) => run.events.filter((e) => e.kind === kind);
export const ID = { read: 'toolu_01P3qQFEnbRvtgzudGanPtk7', invoice: 'toolu_01RitmPwFcTYQo5mUdAuCt2D', decide: 'toolu_012EuiH6eiFUizRCcfXyKrPq', refund: 'toolu_01GhBWwAtdRoMvoKvfpLUWi2', audit: 'toolu_01NMvFn6Nqbv85QXRUqojYjA', invalid: 'toolu_015U7XRP1y7pr5hm9zmCR82d', plan: 'toolu_012Kk1wDpxh8RGX2ErDh5wZb', reaudit: 'toolu_017iYmpaxAwVHeGwdmqPUZLd', fallback: 'toolu_01JUfgvKtE4ve6a6yQZaYdXg', blocked: 'blk1' };
export const dis = (k) => ev('dispatch').find((e) => e.data.toolUseId === ID[k])?.data;
export const end = (k) => ev('dispatch.end').find((e) => e.data.toolUseId === ID[k])?.data;
export const tr = (k) => up.transcripts.find((t) => t.meta.toolUseId === ID[k]);
export const step = (k) => up.phases.flatMap((p) => p.steps ?? []).find((s) => s.id === ID[k]);
export const verified = (target) => ev('verify.run').filter((e) => e.data.target === target).map((e) => e.data);
// The three assignments, then an invalid setting, a closed lite route and no route at all, on one project of the shipped dispatch step.
export const BRIEF = {
  read: ['ukit-small-task-maintainer', 'Read docs/TASKS.md and src/format.js and report which tasks are done. Change no file.'],
  implement: ['feature-implementer', 'Fix total() in src/invoice.js so that every line is rounded half up to cents.'],
  decide: ['ukit-deep-reasoner', 'Decide which reading of docs/refund.md is right; it is ambiguous. Compare the options and give a verdict. Change no file.'],
};
export async function drive() {
  const oldHome = process.env.HOME; const home = fs.mkdtempSync(path.join(os.tmpdir(), 'l3p-')); process.env.HOME = home;
  try {
    const c = await setup(); const t = path.join(home, 't.jsonl'); fs.writeFileSync(t, `${JSON.stringify({ type: 'user', version: '2.1.332' })}\n`);
    const out = {};
    const go = async (id, kind, config = {}, input = {}) => {
      const [subagent_type, prompt] = BRIEF[kind];
      const payload = { session_id: c.sessionKey, cwd: c.projectRoot, transcript_path: t, permission_mode: 'default', hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: id, subagent_type, prompt, ...input } };
      const r = await dispatchStep({ projectRoot: c.projectRoot, config, payload, managedSettings: [] });
      const d = readEventsOfKinds(c.projectRoot, c.missionId, ['dispatch']).find((e) => e.data.toolUseId === id)?.data;
      const e = readEventsOfKinds(c.projectRoot, c.missionId, ['dispatch.end']).find((x) => x.data.toolUseId === id)?.data;
      out[id] = { r: r?.verdict, d, e, raw: r };
    };
    const route = (unavailable) => ({ orchestration: { routeFallback: { unavailable } } });
    for (const k of ['read', 'implement', 'decide']) await go(k, k);
    await go('invalid', 'implement', route({ cheap: 'quota' }));
    await go('fallback', 'read', route({ lite: 'quota' }));
    await go('blocked', 'read', route({ lite: 'quota', code: 'quota', smart: 'quota' }));
    return out;
  } finally { process.env.HOME = oldHome; fs.rmSync(home, { recursive: true, force: true }); }
}
export const DIRECTOR = { engine: 'claude-code', model: null };
export const ts = (label) => Date.parse(ph(label).at);
export const admitted = ['read', 'invoice', 'decide', 'refund', 'audit', 'plan', 'reaudit', 'fallback'];
export const live = (label) => up.phases.filter((p) => p.mode === 'live' && (!label || p.label === label));
export const oracle = () => JSON.parse(ph('hidden oracle').out);
export const cents = (x) => Math.round(x * 100);
