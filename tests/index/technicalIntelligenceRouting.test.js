import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ROUTE_CATALOG } from '../../src/index/routeCatalog.js';
import { buildRouteSignalText } from '../../src/index/languageTools.js';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const MAX_ACTIVE = 2;

function activeIds(prompt) {
  const raw = prompt.toLowerCase();
  const normalized = buildRouteSignalText(prompt);
  return ROUTE_CATALOG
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
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, MAX_ACTIVE)
    .map((entry) => entry.id);
}

describe('technical-intelligence routing', () => {
  const positives = [
    'how does this app really work? I only have the app.asar',
    'Reverse engineer the compiled binary in ./bin/agent',
    'the dependency behaves differently than the docs, what does it actually do inside?',
    'why did the new version change behaviour of the exporter?',
    'compare two builds of the desktop client and list what changed',
    'tìm hiểu app này thực sự hoạt động thế nào từ file app.asar',
    'thư viện này khác với tài liệu, phân tích bundle đã build giúp mình',
    'phiên bản mới đổi hành vi, so sánh 2 bản build',
    'what is inside this minified bundle in dist/',
    'What exactly is bin/syncd? Give its Go module path and the Go toolchain version it was built with.',
    'what is this binary and which libraries does it link?',
  ];
  it.each(positives)('routes: %s', (prompt) => {
    expect(activeIds(prompt)).toContain('technical-intelligence');
  });

  const negatives = [
    'fix bug in src/a.js where the total is wrong',
    'add an endpoint for listing users',
    'rename variable foo to bar in utils.js',
    'write tests for the payment service',
    'update the README with install steps',
    'refactor the login form component',
    'sửa lỗi hiển thị ở trang đăng nhập',
    'thêm API xuất báo cáo',
    'why is my CSS not applying to the header',
    'fix the binary search in src/search.js',
    'what is the Go version in go.mod?',
    'what is the binary search complexity',
    'what is the executable bit on unix',
  ];
  it.each(negatives)('does not route: %s', (prompt) => {
    expect(activeIds(prompt)).not.toContain('technical-intelligence');
  });

  it('matches .asar and built-bundle file paths', () => {
    const entry = ROUTE_CATALOG.find((e) => e.id === 'technical-intelligence');
    const file = entry.signals.find((s) => s.type === 'file');
    expect(file.regex.test('release/app.asar')).toBe(true);
    expect(file.regex.test('dist/main.min.js')).toBe(true);
    expect(file.regex.test('src/main.js')).toBe(false);
  });

  it('defaults autoRoute on and only drops the entry when explicitly false', async () => {
    // v4: src/index/taskRouting.js imports the single shipped route-task.mjs.
    for (const rel of ['template_project/.claude/ukit/index/route-task.mjs']) {
      const text = await fs.readFile(path.join(ROOT, rel), 'utf8');
      expect(text).toContain('autoRoute !== false');
    }
    const router = await fs.readFile(path.join(ROOT, 'template_project/.claude/ukit/runtime/skill-router-core.mjs'), 'utf8');
    expect(router).toContain('autoRoute !== false');
  });

  it('ships references and the upstream license, with no REA engine mention in the skill', async () => {
    const dir = path.join(ROOT, 'template_project/.claude/skills/technical-intelligence');
    await expect(fs.access(path.join(dir, 'references/lean-router.md'))).resolves.toBeUndefined();
    const lic = await fs.readFile(path.join(dir, 'references/LEANREA-LICENSE.txt'), 'utf8');
    expect(lic).toContain('Copyright (c) 2026 AICodeKing');
    const skill = await fs.readFile(path.join(dir, 'SKILL.md'), 'utf8');
    expect(skill).not.toMatch(/rea-agents|ukit rea|\bREA\b/);
    expect(Buffer.byteLength(skill)).toBeLessThan(6500);
  });
});
