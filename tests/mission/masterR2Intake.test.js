// V5-01 / V5-20 r2 acceptance: late appendix literal, exclusion, suggestion stays context until adopted, resume, language.
import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { classifyKind, extractRequirements, isRestrictionReq } from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';
import { loadGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { getPrompt, listPrompts, readPromptText } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { detectLanguage, getNormalized, putNormalized, resolveLanguagePolicy } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';

afterEach(cleanRoots);
const submit = (c, prompt) => runHook({ projectRoot: c.projectRoot, deadlineMs: 5000, payload: { hook_event_name: 'UserPromptSubmit', session_id: c.sessionKey, prompt } });

const LITERAL = 'maxConcurrentSubagents=8';
const PATH = 'docs/release/x.md';
const MUST = `The release gate must set ${LITERAL} and write the notes to ${PATH}.`;
const NOBILL = 'Do not modify the billing module.';
const SUGG = 'Consider using SQLite instead of JSON files.';
const filler = Array.from({ length: 400 }, (_, i) => `Context sentence number ${i} describes the legacy background of the importer, its history and the surrounding systems only.`).join(' ');
const master = `Build the release importer.\n${filler}\n\nAppendix\n${MUST}\n${NOBILL}\n${SUGG}`;

async function intake() {
  const c = await setup();
  await submit(c, master);
  const g = await loadGraph(c);
  const reqs = Object.values(g.state.reqs);
  const find = (re) => reqs.find((r) => re.test(r.text));
  const hasTask = (r) => Object.values(g.state.tasks).some((t) => (t.reqIds || []).includes(r.id));
  return { c, g, reqs, find, hasTask };
}

describe('suggestion kind (V5-01)', () => {
  it('advisory wording (EN and VI) is a suggestion restriction', () => {
    for (const t of [
    'Consider using SQLite instead of JSON files', 'You could optionally cache the result', 'One alternative is a queue',
    'We suggest Redis', 'You may want to retry', 'Có thể cân nhắc dùng Redis', 'Gợi ý: dùng Redis', 'Phương án khác là dùng Postgres',
    ]) {
      expect(classifyKind(t)).toBe('suggestion');
      expect(isRestrictionReq('suggestion', t)).toBe(true);
    }
  });
  it('mandatory marker wins; adoption and questions are not suggestions', () => {
    expect(classifyKind('Consider caching, which is required')).not.toBe('suggestion');
    expect(classifyKind('Bạn phải cân nhắc dùng Redis')).not.toBe('suggestion');
    expect(classifyKind('Use SQLite instead of JSON files')).toBe('feature');
    expect(classifyKind('Could you fix the login?')).not.toBe('suggestion');
  });
});

describe('long master appendix intake', () => {
  it('mandatory appendix requirement keeps literals verbatim, has a task, a span and a sha-verified side file', async () => {
    const { c, g, find, hasTask } = await intake();
    const r = find(/maxConcurrentSubagents=8/);
    expect(r).toBeTruthy();
    expect(r.text).toContain(LITERAL);
    expect(r.text).toContain(PATH);
    expect(hasTask(r)).toBe(true);
    const rec = listPrompts(c.projectRoot, c.missionId).find((p) => p.truncated);
    expect(rec.fullRef).toMatch(/^prompts\/P-\d+\.txt$/);
    const full = readPromptText(c.projectRoot, c.missionId, rec);
    expect(full.complete).toBe(true);
    expect(full.text).toContain(`${LITERAL} and write the notes to ${PATH}`);
    expect(crypto.createHash('sha256').update(full.text).digest('hex')).toBe(rec.fullSha256);
    expect(r.span.promptId).toBe(rec.promptId);
    expect(full.text.slice(r.span.start, r.span.end)).toBe(r.text);
    expect(g.state.rev).toBeGreaterThan(0);
  });
  it('explicit exclusion is a prohibition restriction with no task', async () => {
    const { find, hasTask } = await intake();
    const r = find(/billing module/);
    expect(r.kind).toBe('prohibition');
    expect(isRestrictionReq(r.kind, r.text)).toBe(true);
    expect(hasTask(r)).toBe(false);
  });
  it('suggested alternative is kind suggestion with no task', async () => {
    const { find, hasTask } = await intake();
    const r = find(/Consider using SQLite/);
    expect(r.kind).toBe('suggestion');
    expect(hasTask(r)).toBe(false);
  });
  it('owner adopting the suggestion later yields a requirement with a task', async () => {
    const { c } = await intake();
    await submit(c, 'Use SQLite instead of JSON files');
    const g = await loadGraph(c);
    const adopted = Object.values(g.state.reqs).filter((r) => r.text === 'Use SQLite instead of JSON files');
    expect(adopted).toHaveLength(1);
    expect(adopted[0].kind).toBe('feature');
    expect(adopted[0].status).toBe('active');
    expect(Object.values(g.state.tasks).some((t) => (t.reqIds || []).includes(adopted[0].id))).toBe(true);
  });
  it('resume: restore output renders and the full original prompt is still readable', async () => {
    const { c } = await intake();
    const out = await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect(typeof out === 'string' ? out : JSON.stringify(out)).toContain(c.missionId);
    const rec = listPrompts(c.projectRoot, c.missionId).find((p) => p.truncated);
    const t = readPromptText(c.projectRoot, c.missionId, rec.promptId);
    expect(t.complete).toBe(true);
    expect(t.text).toBe(master);
    expect(getPrompt(c.projectRoot, c.missionId, rec.promptId).fullSha256).toBe(rec.fullSha256);
  });
});

describe('mid-sentence advisory clause (V5-01 r3)', () => {
  it.each([
    ['Use the cache layer, ideally with a TTL of 5 min', 'ideally with a TTL of 5 min'],
    ['Add retries — optionally exponential backoff', 'optionally exponential backoff'],
    ['Add retries, preferably with jitter', 'preferably with jitter'],
    ['Write the export, if possible as streaming', 'if possible as streaming'],
    ['Dùng lớp cache, tốt nhất là TTL 5 phút', 'tốt nhất là TTL 5 phút'],
    ['Thêm retry, nếu được thì dùng backoff luỹ thừa', 'nếu được thì dùng backoff luỹ thừa'],
    ['Thêm retry, có thể dùng jitter', 'có thể dùng jitter'],
  ])('%s keeps the mandatory clause and attaches a suggestion', (text, adv) => {
    const { requirements: [r] } = extractRequirements(text);
    expect(r.kind).not.toBe('suggestion');
    expect(isRestrictionReq(r.kind, r.text)).toBe(false);
    expect(r.suggestions).toEqual([adv]);
  });
  it('no false positives: must optionally, backtick literals, plain sentences', () => {
    for (const t of ['The gate must optionally retry', 'Set `ideally` to true in config.json', 'Use the `if possible` flag', 'Add the cache layer with a TTL of 5 min']) {
      expect(extractRequirements(t).requirements[0].suggestions).toBeUndefined();
    }
  });
  it('through the capture hook the requirement keeps its task and carries the suggestion', async () => {
    const c = await setup();
    await submit(c, 'Use the cache layer, ideally with a TTL of 5 min.');
    const g = await loadGraph(c);
    const [r] = Object.values(g.state.reqs);
    expect(r.kind).not.toBe('suggestion');
    expect(r.suggestions).toEqual(['ideally with a TTL of 5 min']);
    expect(Object.values(g.state.tasks).some((t) => (t.reqIds || []).includes(r.id))).toBe(true);
  });
});

describe('optional technique marker (V5-06)', () => {
  it.each(['You may use Redis for the cache', 'You may use a queue for the retries', 'Bạn có thể dùng Redis để cache'])(
    '"%s" is context, not a mandatory requirement or AC', async (text) => {
      expect(classifyKind(text)).toBe('suggestion');
      const c = await setup();
      await submit(c, `Build the importer. ${text}.`);
      const g = await loadGraph(c);
      const opt = Object.values(g.state.reqs).find((r) => /Redis|queue/.test(r.text));
      expect(opt.kind).toBe('suggestion');
      expect(Object.values(g.state.tasks).some((t) => (t.reqIds || []).includes(opt.id))).toBe(false);
      expect(Object.values(g.state.acs || {}).some((a) => a.reqId === opt.id)).toBe(false);
    });
});

describe('language policy r2 (V5-20)', () => {
  const en = `Please build the importer. It must write ${PATH} and set ${LITERAL}. If the gate fails after the second retry, then stop and report.`;
  const vi = `Hãy xây dựng bộ nhập liệu. Nó phải ghi vào ${PATH} và đặt ${LITERAL}. Nếu cổng kiểm tra thất bại sau lần thử lại thứ hai, thì dừng lại và báo cáo.`;
  it('detects en/vi and delivery defaults to vi for both', () => {
    expect(detectLanguage(en).lang).toBe('en');
    expect(detectLanguage(vi).lang).toBe('vi');
    expect(resolveLanguagePolicy({}).delivery).toBe('vi');
  });
  it('VI master: at most one normalization is stored, the second is refused; EN needs none', async () => {
    const c = await setup();
    await submit(c, vi);
    await submit(c, en);
    const [pv, pe] = listPrompts(c.projectRoot, c.missionId);
    expect(getNormalized(c.projectRoot, c.missionId, pe.textSha256)).toBeNull();
    const first = putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: pv.textSha256, english: en });
    expect(first.ok).toBe(true);
    const second = putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: pv.textSha256, english: 'again' });
    expect(second).toMatchObject({ ok: false, reason: 'budget-exhausted' });
    expect(getNormalized(c.projectRoot, c.missionId, pv.textSha256).english).toBe(en);
  });
});
