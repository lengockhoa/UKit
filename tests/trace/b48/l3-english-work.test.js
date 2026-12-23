// @test-size heavy
// "Use English for implementation, coordination, review, and verification work." A real session given a Vietnamese request (capture), and the rule the installed hooks apply to a Vietnamese brief. Cases: 1
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installed } from './_l3-installed.js';

const cap = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../../docs/release/evidence/v5-b48-l3-english-work.json'), 'utf8'));
const VI = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
let I;
beforeAll(() => { I = installed({ 'src/a.js': 'exports.add = (a, b) => a - b;\n' }, 'l3-english-'); if (I.ukit('install').exit) throw new Error('install'); }, 300_000);
afterAll(() => I?.clean());

describe('a Vietnamese owner gets English work', () => {
  it('V5-02:016 code, briefs, review, checks and commit were English for a Vietnamese request, and a Vietnamese brief is corrected', () => {
    expect(cap.ownerPrompt).toMatch(VI); expect(cap.events.find((e) => e.kind === 'prompt').data.textSha256).toBe(crypto.createHash('sha256').update(cap.ownerPrompt).digest('hex'));
    const agents = cap.calls.filter((c) => c.tool === 'Agent'); expect(agents.map((c) => c.input.subagent_type)).toEqual(['feature-implementer', 'code-reviewer']);
    // coordination: both briefs and what the journal recorded; review and worker reports
    for (const a of agents) { expect(a.input.prompt.length).toBeGreaterThan(300); expect(`${a.input.description}\n${a.input.prompt}`).not.toMatch(VI); expect(a.result.length).toBeGreaterThan(500); expect(a.result).not.toMatch(VI); }
    expect(agents[1].result).toContain('VERDICT: APPROVED');
    // implementation and verification: every call of the Director and the workers, the code, its comment and the commit
    expect(cap.calls.some((c) => c.by === 'worker' && c.tool === 'Write')).toBe(true); expect(cap.calls.some((c) => c.by === 'main' && c.input.command === 'npm test')).toBe(true);
    for (const c of cap.calls) expect(JSON.stringify(c.input), c.tool).not.toMatch(VI);
    expect(cap.after['source after'].out).toMatch(/\/\/ An empty array returns 0/); expect(cap.after['git log'].out).toMatch(/fix: correct add and add average/); expect(cap.after['source after'].out + cap.after['git log'].out).not.toMatch(VI); expect(cap.after['npm test'].exit).toBe(0);
    // only the owner's report is Vietnamese
    expect(cap.result.text).toMatch(/Đã làm[\s\S]*Đã kiểm chứng[\s\S]*Cần làm thêm/);
    // the installed hooks: the request itself asks for English work, a Vietnamese brief is answered with the rule, an English one is not
    expect(I.say('vi', 'Hãy sửa lỗi hàm add trong src/a.js và giao cho một subagent làm việc này.').out).toMatch(/English/);
    const brief = (id, prompt) => I.event('vi', 'PreToolUse', { tool_name: 'Agent', tool_use_id: id, tool_input: { subagent_type: 'feature-implementer', description: 'fix add', prompt } });
    const vi = brief('w-vi', 'Hãy sửa hàm add trong src/a.js để trả về tổng của hai số, sau đó chạy kiểm thử.'); expect(vi.out).toContain('[language] This subagent brief is Vietnamese; write assignment briefs in English'); expect(vi.exit.every((c) => c === 0)).toBe(true); expect(vi.out).not.toMatch(/"permissionDecision":\s*"deny"/);
    expect(brief('w-en', 'Fix add in src/a.js so it returns the sum of both numbers, then run the tests.').out).not.toContain('[language]');
  }, 300_000);
});
