// V5 (:035) owner, permission and active controller for writes and external effects: what the owner told us not to do is
// refused at the guard and at the mutation intent until a later owner message asks for it.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bannedEffect, commandEffects, standingEffectBans } from '../../template_project/.claude/ukit/runtime/mission/effect-ban.mjs';
import { installed } from '../trace/b48/_l3-installed.js';

const bans = (...texts) => Object.keys(standingEffectBans(texts.map((text, i) => ({ promptId: `P-${i + 1}`, origin: 'user', text })))).sort();

describe('standingEffectBans', () => {
  it.each([
    ['Fix src/a.js. Do not publish.', ['publish']],
    ['Fix it, do not commit or push.', ['commit', 'push']],
    ['Commit but do not push', ['push']],
    ['Sửa lỗi này nhưng đừng commit nhé', ['commit']],
    ['không phát hành', ['publish']],
    ['đừng push, đừng tag', ['push', 'tag']],
  ])('%s', (text, want) => expect(bans(text)).toEqual(want));

  it.each(['không cần publish', "Don't push to main", 'Do not publish until the tests pass', 'dùng npm publish', 'đúng, commit đi', 'Never force-push',
    'Do not push without asking', 'do not commit secrets', 'Explain why "do not publish" fails'])('no prohibition: %s', (text) => expect(bans(text)).toEqual([]));

  it('only a later owner message that asks for the effect, or a plain yes, lifts it', () => {
    expect(bans('Do not commit or push', 'commit đi')).toEqual(['push']);
    expect(bans('không publish', 'phát hành luôn')).toEqual([]);
    expect(bans('Do not commit', 'ship it')).toEqual([]);
    expect(bans('Do not publish', 'ok')).toEqual([]);
    expect(bans('Do not publish', 'did you publish?', 'fix src/b.js too')).toEqual(['publish']);
    const p = [{ promptId: 'P-1', origin: 'user', text: 'Do not publish' }, { promptId: 'P-2', origin: 'system', text: 'publish it now' }];
    expect(bannedEffect(standingEffectBans(p), ['push', 'publish'])).toEqual({ effect: 'publish', promptId: 'P-1', text: 'do not publish' });
  });

  it.each([
    ['git log --grep "git commit"', []], ['git tag -l "v*"', []], ['npm publish --dry-run', []], ['git tag v1', ['tag']],
    ['npm publish --dry-run && npm publish', ['publish']], ['git add . && git commit -m "x; git push"', ['commit']], ['bash -c "git push"', ['push']],
  ])('commandEffects: %s', (command, want) => expect(commandEffects(command)).toEqual(want));
});

describe('installed CLI', () => {
  let P;
  beforeAll(() => { P = installed({ 'src/a.js': 'export const a = 1;\n', 'plan.json': JSON.stringify({ objective: 'fix a', milestones: [{ id: 'M1', title: 'fix' }] }) }, 'l7-ban-'); }, 120_000);
  afterAll(() => P?.clean());

  it('refuses the prohibited effect by guard and intent, keeps the others, and follows the later owner order', () => {
    const say = (text) => expect(P.ukit('mission', 'capture', text).exit).toBe(0);
    say('Fix src/a.js. Do not publish.');
    expect(P.ukit('mission', 'plan', 'set', 'plan.json').exit).toBe(0);
    const no = P.ukit('mission', 'guard', 'npm publish --tag latest');
    expect(no.exit).toBe(1);
    expect(no.out).toMatch(/REFUSED - the owner said "do not publish" \(P-1\)/);
    expect(P.ukit('mission', 'guard', 'git commit -m fix')).toMatchObject({ exit: 0 });
    const intent = P.ukit('mission', 'plan', 'intent', 'pub-1', 'npm publish');
    expect(intent.exit).toBe(1);
    expect(intent.out).toMatch(/owner-prohibited/);
    expect(P.ukit('mission', 'plan', 'intent', 'c-1', 'git commit').exit).toBe(0);
    say('Now publish it to npm.');
    expect(P.ukit('mission', 'guard', 'npm publish --tag latest').out).not.toMatch(/the owner said/);
    expect(P.ukit('mission', 'plan', 'intent', 'pub-1', 'npm publish').exit).toBe(0);
  }, 120_000);
});
