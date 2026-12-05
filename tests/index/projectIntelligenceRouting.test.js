// Natural-language activation of the project-intelligence skill (en + vi), with negatives that
// must stay on their own skills (README edits, ordinary bugs, compiled-binary investigation).
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { ROUTE_CATALOG } from '../../src/index/routeCatalog.js';
import { ROUTE_CATALOG as TEMPLATE_CATALOG } from '../../template_project/.claude/ukit/index/route-catalog.mjs';
import { buildRouteSignalText } from '../../src/index/languageTools.js';

function activeIds(prompt, catalog = ROUTE_CATALOG) {
  const raw = prompt.toLowerCase();
  const normalized = buildRouteSignalText(prompt);
  return catalog
    .map((entry) => {
      let score = 0;
      for (const signal of entry.signals) {
        if (signal.type !== 'prompt') continue;
        signal.regex.lastIndex = 0;
        const direct = signal.regex.test(raw);
        signal.regex.lastIndex = 0;
        const folded = !direct && signal.regex.test(normalized);
        if (direct) score += signal.score;
        else if (folded) score += Math.max(1, signal.score - 1);
      }
      return { id: entry.id, order: entry.order, score };
    })
    .filter((e) => e.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, 2)
    .map((e) => e.id);
}

export const PI_POSITIVES = [
  'Create full technical documentation of this project.',
  'Generate a comprehensive project description that I can send to another AI agent.',
  'Explain the complete existing project architecture and implementation.',
  'Update the project documentation to reflect the current repository.',
  'Save a new version of the technical documentation.',
  'Compare these project documentation versions.',
  'Evaluate how this project has changed over time.',
  'Determine whether recent refactoring actually improved the project.',
  'Identify architectural regressions and newly introduced technical debt.',
  'Validate whether the existing technical documentation is still accurate.',
  'Tạo tài liệu kỹ thuật đầy đủ cho dự án này',
  'Mô tả toàn bộ dự án để mình gửi cho một AI khác',
  'Giải thích toàn bộ kiến trúc hệ thống hiện tại',
  'So sánh các phiên bản tài liệu mô tả dự án',
  'Dự án đã thay đổi như thế nào qua các phiên bản?',
  'Đợt refactor vừa rồi có thực sự cải thiện dự án không?',
  'Kiểm tra tài liệu kiến trúc còn đúng với code không',
  'Tim no ky thuat moi va hoi quy kien truc',
];

export const PI_NEGATIVES = [
  'update the README with install steps',
  'fix bug in src/a.js where the total is wrong',
  'compare two builds of the desktop client and list what changed',
  'how does this app really work? I only have the app.asar',
  'add an endpoint for listing users',
  'refactor the login form component',
  'sửa lỗi hiển thị ở trang đăng nhập',
  'update docs/STATUS.md with the current state',
  'write a docstring for parseConfig',
];

describe('project-intelligence routing', () => {
  it.each(PI_POSITIVES)('routes: %s', (prompt) => {
    expect(activeIds(prompt)).toContain('project-intelligence');
  });
  it.each(PI_NEGATIVES)('does not route: %s', (prompt) => {
    expect(activeIds(prompt)).not.toContain('project-intelligence');
  });
  it('template catalog carries the identical entry', () => {
    const a = ROUTE_CATALOG.find((e) => e.id === 'project-intelligence');
    const b = TEMPLATE_CATALOG.find((e) => e.id === 'project-intelligence');
    expect(String(b.signals[0].regex)).toBe(String(a.signals[0].regex));
    expect(fs.existsSync(`template_project/${a.path}`)).toBe(true);
  });
});
