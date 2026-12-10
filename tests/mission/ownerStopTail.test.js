// Owner STOP with a reinforcing tail that adds no instruction; real tasks/questions stay non-stop.
import { describe, expect, it } from 'vitest';
import { classifyOwnerControl } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const kind = (p) => classifyOwnerControl(p).kind;
describe('owner stop reinforcing tail', () => {
  it.each([
    'dừng lại, không làm gì nữa', 'dừng lại đi', 'dừng hết lại', 'stop lại, đừng làm gì thêm', 'thôi dừng lại, chờ tôi',
    'dừng lại. Không làm gì nữa', 'stop, do nothing more', 'stop now and wait', "stop. don't do anything else", 'Stop, do nothing else',
    'dừng lại', 'stop',
    'stop. I will do it myself', 'dừng lại. Tôi tự sửa', 'stop. Thanks', 'stop! wait for me', 'stop. continuing is not allowed',
    'dừng lại. tiếp tục thì hỏng', 'dừng lại. tiếp tục sau', 'dừng lại. làm tiếp mai', 'stop. resume tomorrow', 'stop. carry on later',
    'stop. continue and you break prod', 'stop. proceed only after I review', 'stop. keep going is bad advice',
    'stop. continue? no', 'stop. resume? never', 'dừng lại. tiếp tục?',
    // G22: repeated stop phrase / "don't continue" reinforcement (missed in 3.9.2 and 5.2.28).
    'STOP, dừng lại ngay', "stop, don't continue", 'dừng lại, đừng tiếp tục', 'stop, stop now',
  ])('stop: %s', (p) => expect(kind(p)).toBe('stop'));
  it.each([
    'dừng lại rồi sửa file a.js', 'stop the server and restart it', 'stop using lodash in utils', 'sao lại dừng?',
    'stop, then fix the bug', 'dừng lại, sửa lỗi login', 'stop and run the tests', 'dừng lại, không làm gì nữa nhưng hãy sửa a.js',
    'stop doing nothing and deploy', 'dừng lại đi. Sau đó chạy test', 'dừng lại. Và push đi', 'dừng lại. sau đó sửa a.js',
    "stop, don't continue the release but fix a.js", 'dừng lại, đừng tiếp tục mà sửa a.js',     'stop. ok continue', 'stop. continue', 'dừng lại. ok tiếp tục đi', 'dừng lại. tiếp tục nhé', 'stop. continue please', 'dừng lại. sửa a.js được không?', 'stop. then fix the bug?',
  ])('not stop: %s', (p) => expect(kind(p)).toBe(null));
});

import { extractRequirements } from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';
describe('omp @file wrapper lines', () => {
  it('drops <file name=...> / </file> lines, keeps content', () => {
    const r = extractRequirements('fix the login bug\n<file name="/tmp/a.txt">\nadd a retry to fetchUser\n</file>');
    const texts = r.requirements.map((x) => x.text);
    expect(texts.some((t) => /<\/?file/i.test(t))).toBe(false);
    expect(texts).toContain('add a retry to fetchUser');
  });
});
