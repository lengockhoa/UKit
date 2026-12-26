import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkAdvisorReply } from '../../helpers/advisorOutputContract.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const record = JSON.parse(read('docs/release/evidence/v5-b50-advisor-replies.json'));
const fixtures = fs.readdirSync(path.join(REPO, 'tests/fixtures/advisor-eval')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(read(`tests/fixtures/advisor-eval/${f}`)));

describe('b50: replies a real advisor gave', () => {
  it('V5-07:203 every recorded reply of the real advisor is one prompt that can be pasted as it is, and two prompts in one reply are refused', () => {
    expect(record.origin).toBe('live');
    expect(crypto.createHash('sha256').update(read(record.skill.file)).digest('hex')).toBe(record.skill.sha256);
    expect(record.replies.map((r) => r.id).sort()).toEqual(fixtures.map((f) => f.id).sort());
    for (const r of record.replies) {
      expect(r.exit, r.id).toBe(0);
      expect(checkAdvisorReply(r.reply, fixtures.find((f) => f.id === r.id)), r.id).toEqual({ ok: true, problems: [] });
    }
    const [a, b] = record.replies.map((r) => r.reply);
    expect(checkAdvisorReply(`Prompt 1\n${a}\n\nPrompt 2\n${b}`).problems).toContain('multiple-options');
    expect(checkAdvisorReply(`Dưới đây là prompt:\n${a}`).problems).toContain('preamble');
  });
});
