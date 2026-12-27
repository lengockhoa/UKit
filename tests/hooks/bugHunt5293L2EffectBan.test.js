import { describe, expect, it } from 'vitest';
import { standingEffectBans } from '../../template_project/.claude/ukit/runtime/mission/effect-ban.mjs';

const bans = (...texts) => Object.keys(standingEffectBans(texts.map((text, i) => ({ promptId: `P-${i + 1}`, origin: 'user', text })))).sort().join();
// One row per wording, checked for every effect word; a failure lists every wording that gave another answer.
const EFFECTS = [['publish', 'publish'], ['release', 'publish'], ['commit', 'commit'], ['push', 'push'], ['tag', 'tag']];
const wrong = (rows, want) => EFFECTS.flatMap(([word, effect]) => rows.map((row) => row.replaceAll('X', word)).filter((text) => bans(text) !== (want ? effect : '')));

describe('5.2.93 lane 2: owner bans the command gate missed', () => {
  it('typed without marks', () => {
    expect(wrong(['cam X', 'nghiem cam X', 'khoan X da', 'khoan hay X', 'khong X nhe', 'khong duoc X', 'khong nen X', 'khong X nua',
      'tuyet doi khong X', 'sua loi login, cam X', 'sua loi login nhung khong X'], true)).toEqual([]);
  });
  it('other Vietnamese verbs and a named addressee', () => {
    expect(wrong(['nghiêm cấm X', 'không cho X', 'không cho phép X', 'không được phép X', 'tạm dừng X', 'tạm ngưng X', 'hoãn X', 'chớ X',
      'bạn đừng X', 'các bạn đừng X nhé', 'bạn không được X', 'sửa lỗi login, bạn đừng X', 'bạn đừng X'.normalize('NFD')], true)).toEqual([]);
  });
  it('written after the effect', () => {
    expect(wrong(['X là cấm', 'X vẫn bị cấm', 'X thì cấm', 'X bi cam', 'việc X bị cấm', 'X is banned', 'X is still forbidden', 'X is prohibited',
      'X is not allowed', "X isn't allowed", 'X is off-limits', 'fix the login bug, X is banned'], true)).toEqual([]);
  });
  it('a question, a lifted ban, a status, a quote, thanks or a banned user is no ban', () => {
    expect(wrong(['X bị cấm à?', 'X is banned?', 'khong X?', 'why is X banned', 'X is not banned', 'X is no longer banned', 'X không bị cấm', 'không cấm X',
      'khong cam X', 'npm says 403, X is forbidden', 'npm báo lỗi, không cho X', 'the log says: X is forbidden', 'if the token is missing, X is not allowed',
      'user bị cấm X', 'em bị cấm X', 'tôi không được phép X', 'npm không cho X', 'đã tạm dừng X', 'cam on, X', 'khong can X', 'khong X duoc',
      'khong biet nen sua hay X', 'không biết nên sửa hay X', 'X to main is not allowed', 'dung X'], false)).toEqual([]);
  });
  it('an order typed without marks lifts such a ban; a question or a wait does not', () => {
    const all = 'khong commit, khong push, khong tag, khong publish';
    const every = 'commit,publish,push,tag';
    expect(bans(all)).toBe(every);
    expect(['publish di', 'cu publish di', 'publish duoc roi', 'phat hanh luon', 'publish ban nay di', 'publish len npm di', 'release it'].filter((order) => bans(all, order) !== '')).toEqual([]);
    expect(bans(all, 'commit di')).toBe('publish,push,tag');
    expect(['publish chua', 'dung publish di', 'khi nao anh bao, publish di', 'de toi xem lai, push di', 'commit nay bi sai', 'cam on'].filter((text) => bans(all, text) !== every)).toEqual([]);
  });
  it('without marks "hay" may open an order', () => {
    expect(bans('khong commit, hay push')).toBe('commit');
  });
});
