// Deterministic checks for the UKit Advisor PROMPT-ONLY output contract (owner amendment
// to §7): the whole reply must be exactly one Vietnamese prompt that can be pasted into
// Claude Code without removing anything. Used by the unit test (synthetic samples) and by
// scripts/dev/advisor-live-eval.mjs (real Codex replies).

const VIETNAMESE_MARKS = /[ăâđêôơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i;

const FORBIDDEN = [
  { id: 'code-fence', re: /```|~~~/ },
  { id: 'analysis-section', re: /^\s*(?:#{1,6}\s*|\*\*)?\s*(NHẬN ĐỊNH|LƯU Ý|GIẢI THÍCH|PHÂN TÍCH|CHẨN ĐOÁN)(?=[\s:*]|$)/imu },
  { id: 'prompt-heading', re: /^\s*(?:#{1,6}\s*|\*\*)?\s*PROMPT\s+(GỬI|CHO)\s+CLAUDE/imu },
  { id: 'preamble', re: /^\s*(Dưới đây là|Đây là (prompt|lời nhắc)|Here is|Here's|Bạn có thể (copy|gửi)|Prompt:)/iu },
  { id: 'multiple-options', re: /^\s*(?:#{1,6}\s*|\*\*)?\s*(Phương án|Option|Prompt)\s*(\d+|[AB])\b/imu },
  // A bare English status token before the prompt (e.g. a leaked "Writing" line).
  { id: 'status-line', re: /^\s*[A-Za-z]+(?:[ .…]+[A-Za-z]+){0,2}[.…:]*\s*\n/ },
  // A de-fenced code block label ("Plain text", "bash") on its own line.
  { id: 'code-label', re: /^\s*(Plain text|Text|bash|sh|shell|Copy code)\s*$/im },
  { id: 'report-not-prompt', re: /^\s*(?:#{1,6}\s*|\*\*)?\s*(Kết luận|Khuyến nghị cho Claude Code|Phát hiện)\b/imu },
  { id: 'addressed-to-owner', re: /(Hãy dán|dán (toàn bộ )?(nội dung|output)|tôi sẽ chỉ xuất|bạn có thể gửi)/iu },
  { id: 'closing-remark', re: /\n\s*(Hy vọng|Chúc|Nếu (bạn|anh|chị) cần thêm|Let me know)[^\n]*$/iu },
];

// Fixture patterns may start with the portable `(?i)` flag, which JS RegExp lacks.
export function fixturePattern(source) {
  const insensitive = source.startsWith('(?i)');
  return new RegExp(insensitive ? source.slice(4) : source, insensitive ? 'iu' : 'u');
}

export function checkAdvisorReply(reply, fixture = {}) {
  const problems = [];
  const text = String(reply ?? '').trim();
  if (text === '') problems.push('empty-reply');
  if (text && !VIETNAMESE_MARKS.test(text)) problems.push('not-vietnamese');
  for (const { id, re } of FORBIDDEN) {
    if (re.test(text)) problems.push(id);
  }
  for (const pattern of fixture.mustInclude ?? []) {
    if (!fixturePattern(pattern).test(text)) problems.push(`missing:${pattern}`);
  }
  for (const pattern of fixture.mustNotInclude ?? []) {
    if (fixturePattern(pattern).test(text)) problems.push(`forbidden:${pattern}`);
  }
  return { ok: problems.length === 0, problems };
}
