// @test-serial compares real wall times: the release suite runs it alone
import { describe, it, expect } from 'vitest';
import { commandEffects } from '../../template_project/.claude/ukit/runtime/mission/effect-ban.mjs';

const long = (unit) => unit.repeat(Math.ceil(200_000 / unit.length));
const timed = (run) => { const at = Date.now(); run(); return Date.now() - at; };

describe('reading a very long shell text for its effects', () => {
  it.each(['$(', '$((', '<<E\n', '"$(', '<<a ', '$(a;'])('stays fast on repeated %j', (unit) => {
    expect(timed(() => commandEffects(long(unit)))).toBeLessThan(3000);
  });

  it('reads a text nested past the limit as able to do anything, so a standing ban still refuses it', () => {
    const deep = `${'$('.repeat(40)}ls${')'.repeat(40)}`;
    expect(commandEffects(deep)).toEqual(expect.arrayContaining(['commit', 'push', 'tag', 'publish']));
    expect(commandEffects(`${'$('.repeat(10)}git push${')'.repeat(10)}`)).toEqual(['push']);
    expect(commandEffects('echo "$(date)" && ls')).toEqual([]);
  });

  it('keeps reading here-documents as before', () => {
    expect(commandEffects('cat <<E\ngit push\nE\n')).toEqual([]);
    expect(commandEffects('bash <<E\ngit push\nE\n')).toEqual(['push']);
    expect(commandEffects('echo $((1<<4))\ngit push')).toEqual(['push']);
  });
});
