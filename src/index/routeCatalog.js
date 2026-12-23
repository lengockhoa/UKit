import { promises as fs, readFileSync } from 'node:fs';
import path from 'node:path';

export const ROUTE_CATALOG = [
  {
    id: 'duraone',
    path: '.claude/skills/duraone/SKILL.md',
    order: 0,
    signals: [
      { type: 'prompt', regex: /\b(duraone|fe_duraone|be_duraone)\b/i, score: 6 },
      { type: 'prompt', regex: /\b(nuxt\s*3|sanic|options api)\b/i, score: 2 },
      { type: 'command', regex: /\b(duraone|fe_duraone|be_duraone)\b/i, score: 5 },
      { type: 'file', regex: /(?:^|\/)(?:FE_DuraOne|BE_DuraOne)(?:\/|$)|(?:^|\/)SQL\/duraone(?:\/|$)|\bduraone\b/i, score: 6 },
    ],
  },
  {
    id: 'frontend-vue',
    path: '.claude/skills/frontend-vue/SKILL.md',
    order: 1,
    signals: [
      { type: 'prompt', regex: /\b(vue|nuxt|composable|pinia|script setup|options api)\b/i, score: 5 },
      { type: 'command', regex: /\b(vue|nuxt|pinia)\b/i, score: 3 },
      { type: 'file', regex: /(?:^|\/)(?:src\/)?composables\/|(?:^|\/)(?:app\.vue|nuxt\.config\.(?:js|ts)|pages\/.*\.vue$|components\/.*\.vue$|layouts\/.*\.vue$|plugins\/|middleware\/)|\.vue$/i, score: 5 },
    ],
  },
  {
    id: 'docker-packaging',
    path: '.claude/skills/docker-packaging/SKILL.md',
    order: 2,
    contextMode: 'standalone',
    signals: [
      { type: 'prompt', regex: /\b(docker|docker[\s-]?compose|compose\.ya?ml|dockerfile|containeriz(?:e|ation)|container(?:s|ized)?|multi[\s-]?stage(?:[\s-]?build)?|docker[\s-]?image|healthcheck)\b/i, score: 7 },
      { type: 'prompt', regex: /\b(package .*docker|run .*docker|ship .*docker|deploy .*docker)\b/i, score: 6 },
      { type: 'command', regex: /\b(docker|docker[\s-]?compose|dockerfile|docker[\s-]?build|docker[\s-]?run|compose\.ya?ml)\b/i, score: 5 },
      { type: 'file', regex: /(?:^|\/)(?:Dockerfile|docker-compose(?:\.ya?ml)?|compose\.ya?ml|\.dockerignore)$/i, score: 8 },
    ],
  },
  {
    id: 'frontend',
    path: '.claude/skills/frontend/SKILL.md',
    order: 3,
    signals: [
      { type: 'prompt', regex: /\b(ui|ux|frontend|component|page|screen|layout|responsive|accessibility|a11y|render)\b/i, score: 4 },
      { type: 'command', regex: /\b(storybook|vite|webpack|frontend|react|next|svelte|angular)\b/i, score: 3 },
      { type: 'file', regex: /(?:^|\/)(?:src\/)?(?:components|ui|pages|screens|layouts)\/|\.jsx$|\.tsx$|\.css$|\.scss$|\.sass$|\.less$/i, score: 4 },
    ],
  },
  {
    id: 'uiux',
    path: '.claude/skills/uiux/SKILL.md',
    order: 2.5,
    // Compact "first steps" injected by the router whenever this skill is active (hook + route-task share it).
    firstSteps: 'uiux first steps: (1) run `node .claude/ukit/uiux/uiux.mjs route "<goal>"` first, then Read .claude/skills/uiux/SKILL.md; (2) `uiux.mjs inventory --query <name>` before creating any component; reuse existing tokens/components; (3) preserve every existing feature, column and action; dense tables: one line per row, 1-3 frequent row actions inline, the rest in one overflow menu; (4) after editing UI files, verify in a browser: `uiux.mjs verify --url <url> --label after` — `node --check` is not verification; skip only with a concrete reason named in the final reply; (5) `uiux.mjs debt --files <touched>` before done; (6) final reply states which visual checks ran, or why not.',
    signals: [
      { type: 'prompt', regex: /\b(ui|ux|ui\/ux|uiux|ukit:uiux|user interface|web interface|frontend|front-end|screen|page|components?|toolbar|filter bar|css|stylesheets?|(?:current|existing|visual|ui|interface|page|screen|app) design|design (?:of|for) (?:the |this )?(?:page|screen|ui|app)|(?:list|detail|table|grid|kanban|board|run|activity) view|component|layout|responsive|mobile layout|dashboard|data table|table view|form|settings page|modal|dialog|drawer|popover|dropdown|menu|toast|notification (?:ui|center|panel|bell|badge)|sidebar|navbar|navigation|app shell|onboarding|empty state|loading state|skeleton|chat ui|chat interface|streaming ui|landing page|hero section|redesign|restyle|polish|look and feel|visual|styling|theme|dark mode|design system|design tokens?|typography|spacing|accessibility|a11y|wcag|keyboard navigation|focus state)\b/i, score: 5 },
      { type: 'prompt', regex: /\b(?:(?:ai|chat|assistant|copilot|agent)(?: assistant)? (?:workspace|panel|window|sidebar|thread|composer)|(?:conversation|chat|thread|message) (?:view|panel|pane|list|bubbles?)|(?:stop|retry|regenerate|cancel)(?: ?\/ ?| and | or )(?:stop|retry|regenerate|cancel) (?:button|control|action)s?|(?:stop|retry|regenerate) buttons?|streaming (?:responses?|answers?|replies|text|tokens?) (?:in|with|and)\b[^.]{0,60}\b(?:stop|retry|citations?|tool[- ]activity)|citations? (?:to|in|chips?|links?|popovers?|footnotes?|panel)\b[^.]{0,30}\b(?:document|source|message|answer|response|reply|panel|preview)|(?:tool|agent)[- ](?:activity|call|status|progress) (?:states?|indicators?|cards?|rows?|chips?|ui|display))\b/i, score: 5 },
      { type: 'prompt', regex: /\b(?:(?:admin|detail|side|split|settings|filter) panel|(?:table|list|card|form) component|pagination controls)\b/i, score: 5 },
      { type: 'prompt', regex: /\b(giao dien|man hinh|bo cuc|nut bam|bieu mau|bang du lieu|trang chu|trang quan tri|trang cai dat|thanh dieu huong|hop thoai|dep hon|lam dep|thiet ke lai|trai nghiem nguoi dung|kha nang truy cap)\b/i, score: 5 },
      { type: 'prompt', regex: /\b(look(?:s)? (?:professional|better|modern|polished)|make it (?:look|feel)|can'?t find the|hard to (?:find|read|use)|pixel-perfect|premium ui|enterprise (?:ui|look))\b/i, score: 3 },
      { type: 'command', regex: /\b(uiux|ukit:uiux|storybook|figma|tailwind|uiux\.mjs)\b/i, score: 5 },
      { type: 'file', regex: /\.(?:vue|svelte|jsx|tsx|astro|html?|css|scss|sass|less|hbs|ejs|njk|erb|cshtml|razor)$|\.blade\.php$|\.stories\.[cm]?[jt]sx?$|(?:^|\/)(?:src\/)?(?:components|pages|screens|layouts|views|widgets|ui)\/|(?:^|\/)tailwind\.config\.[cm]?[jt]s$|(?:^|\/)(?:design-)?tokens?\.(?:json|css|[cm]?[jt]s)$|(?:^|\/)DESIGN\.md$/i, score: 5 },
    ],
  },
  {
    id: 'backend-api',
    path: '.claude/skills/backend-api/SKILL.md',
    order: 4,
    signals: [
      { type: 'prompt', regex: /\b(api|endpoint|route handler|controller|service|backend|sanic|express|fastify|nest|nestjs|koa|hono)\b/i, score: 5 },
      { type: 'command', regex: /\b(curl|httpie|api|endpoint|express|fastify|nest|koa|hono)\b/i, score: 3 },
      { type: 'file', regex: /(?:^|\/)(?:src\/api\/|api\/|routes?\/|controllers?\/|services?\/)|server\.(?:js|ts|py)$/i, score: 5 },
    ],
  },
  {
    id: 'postgres',
    path: '.claude/skills/postgres/SKILL.md',
    order: 4.5,
    signals: [
      { type: 'prompt', regex: /\b(sql|postgres|postgresql|migration|schema|trigger|stored (?:procedure|function)|materialized view|query plan|explain (?:analy[sz]e|verbose|select|plans?|output)|(?:create|alter|drop|truncate) (?:or replace )?(?:table|view|index|function))\b/i, score: 5 },
      { type: 'command', regex: /\b(psql|prisma|drizzle|knex|sequelize|typeorm)\b/i, score: 4 },
      { type: 'file', regex: /\.(?:sql|psql)$/i, score: 5 },
      { type: 'file', regex: /(?:^|\/)(?:SQL\/|sql\/|database\/|db\/|migrations?\/|prisma\/schema\.prisma$)/i, score: 4 },
    ],
  },
  {
    id: 'rust',
    path: '.claude/skills/rust/SKILL.md',
    order: 4.6,
    signals: [
      // A `.rs` file token only: not a host label (`api.shop.rs`, `www.b92.rs`), not a URL path segment, not the bare
      // docs.rs host; a dotted stem or a following `/` is host/URL context, not a Rust source file. A path prefix
      // (`./`, `../`, `~/`, `/`, `C:/`) or a directory makes it a file, so `src/parser.test.rs` routes; `://` never does.
      { type: 'prompt', regex: /\b(rust|rustc|rustup|rustfmt|cargo|clippy|crates\.io|(?:rust|cargo)\s+crates?|crates?\s+(?:feature|dependenc(?:y|ies)|version)|cargo\.toml|cargo\.lock|rust-toolchain)|((?<![\w.:/~\\-])(?:(?:(?:[A-Za-z]:|\.{1,2}|~)?\/)?(?:[\w.-]+\/)+[\w-]+(?:\.[\w-]+)*|(?!docs\.rs(?![\w/-]|\.[\w/]))[\w-]+)\.rs(?![\w/-]|\.[\w/]))/i, score: 5 },
      { type: 'command', regex: /\b(cargo|rustc|rustup|rustfmt|clippy-driver)\b/i, score: 4 },
      { type: 'file', regex: /\.rs$|(?:^|\/)(?:Cargo\.(?:toml|lock)|rust-toolchain(?:\.toml)?)$/i, score: 5 },
    ],
  },
  {
    id: 'sql-optimization-patterns',
    path: '.claude/skills/sql-optimization-patterns/SKILL.md',
    order: 16,
    signals: [
      { type: 'prompt', regex: /\b(explain (?:analy[sz]e|verbose|select|plans?|output)|query plan|seq scan|full table scan|table scan|n\+1|pg_stat_statements)\b/i, score: 7 },
      { type: 'prompt', regex: /\b(slow query|slow sql|query performance|index tuning|covering index|database latency|query latency|performance bottleneck)\b/i, score: 6 },
      { type: 'command', regex: /\bexplain(?: analyze)?\b|\bpg_stat_statements\b/i, score: 5 },
      { type: 'file', regex: /\.(?:sql|psql)$/i, score: 2 },
    ],
  },
  {
    id: 'discover-security',
    path: '.claude/skills/discover-security/SKILL.md',
    order: 5,
    signals: [
      { type: 'prompt', regex: /\b(auth|authorization|permission|secret|token|security|validation|sanitize|injection|xss|csrf)\b/i, score: 4 },
      { type: 'prompt', regex: /(\b(security (scan|audit|review)|vulnerabilit(y|ies)|cve-?\d*|pentest|penetration test|hacked|breach)\b|b[aả]o m[aậ]t|l[ỗo] h[ổo]ng|b[ịi] hack|qu[ée]t b[aả]o m[aậ]t)/i, score: 6 },
      // a plain "scan the project" request is a security scan ("scan cho tôi project", "quét dự án", "scan my repo"),
      // unless it names another purpose ("scan the repo for unused files");
      // the look-ahead starts only at the verb and is bounded, so a long one-line prompt stays cheap
      { type: 'prompt', regex: /(?=scan\b|qu[ée]t\s)(?!(?![^.!?\n]{0,300}(?:secur|vuln|cve|b[aả]o m[aậ]t|l[ỗo] h[ổo]ng))[^.!?\n]{0,300}\b(?:unused|dead[- ]code|todos?|fixme|performance|slow|typos?|duplicat\w*|large files?|coverage|lint|formatting|unreferenced|orphan\w*|c[oô]ng n[oợ]|tr[uù]ng l[aặ]p|d[uư] th[uừ]a|kh[oô]ng d[uù]ng)(?![\p{L}\p{N}]))(?:\bscan\b(?:\s+\S+){0,3}?\s+(?:project|repo|repository|codebase|source|d[ựu] [áa]n)\b|\bqu[ée]t\s+(?:cho\s+t[ôo]i\s+|gi[úu]p\s+(?:t[ôo]i\s+)?)?(?:project|repo|codebase|source|code|d[ựu] [áa]n))/iu, score: 6 },
      { type: 'command', regex: /\b(audit|npm audit|pnpm audit|yarn audit)\b/i, score: 3 },
      { type: 'file', regex: /\b(auth|security|secret|token|permission|credential|session)\b/i, score: 3 },
    ],
  },
  {
    id: 'code-review',
    path: '.claude/skills/code-review/SKILL.md',
    order: 6,
    signals: [
      { type: 'prompt', regex: /\b(review|audit|regression|diff|pr feedback|code review|kiểm tra|soát)\b/i, score: 4 },
      { type: 'command', regex: /\bgit diff\b|\bgh pr\b|\bdiff\b/i, score: 3 },
    ],
  },
  {
    id: 'debugging-toolkit',
    path: '.claude/skills/debugging-toolkit/SKILL.md',
    order: 7,
    signals: [
      { type: 'prompt', regex: /\b(bug|debug|error|crash|broken|failing|stack trace|triage|fix)\b/i, score: 4 },
      { type: 'command', regex: /\btriage\.mjs\b|\bquery-index\.mjs\b|\bbuild-index\.mjs\b|\brefresh-index\.mjs\b/i, score: 4 },
      { type: 'file', regex: /\b(error|bug|debug)\b/i, score: 2 },
    ],
  },
  {
    id: 'testing-quality',
    path: '.claude/skills/testing-quality/SKILL.md',
    order: 8,
    signals: [
      { type: 'prompt', regex: /\b(tests?|spec|coverage|mock|fixture|assert|vitest|jest|playwright)\b/i, score: 4 },
      { type: 'command', regex: /\b(test|vitest|jest|playwright|cypress)\b/i, score: 4 },
      { type: 'file', regex: /\btest[s]?\/|\.test\.|\.spec\./i, score: 3 },
    ],
  },
  {
    id: 'webapp-testing',
    path: '.claude/skills/webapp-testing/SKILL.md',
    order: 9,
    signals: [
      { type: 'prompt', regex: /\b(playwright|browser|screenshot|localhost|local webapp|networkidle|e2e|end-to-end)\b/i, score: 6 },
      { type: 'command', regex: /\b(playwright|with_server\.py|page\.goto|npm run dev|pnpm dev|yarn dev)\b/i, score: 4 },
      { type: 'file', regex: /(?:^|\/)(?:e2e|playwright)\/|playwright\.config\.(?:js|ts|mjs|cjs)$/i, score: 4 },
    ],
  },
  {
    id: 'systematic-debugging',
    path: '.claude/skills/systematic-debugging/SKILL.md',
    order: 10,
    signals: [
      { type: 'prompt', regex: /\b(root cause|original trigger|trace back|trace backward|call chain|deep stack|where did this come from|find polluter|find-polluter)\b/i, score: 6 },
      { type: 'command', regex: /\bfind-polluter\.sh\b/i, score: 5 },
    ],
  },
  {
    id: 'research',
    path: '.claude/skills/research/SKILL.md',
    order: 11,
    signals: [
      { type: 'prompt', regex: /\b(research|compare|evaluate|trade-?offs?|look\s+up|which library|which package|latest docs?|real-world examples?)\b/i, score: 5 },
      { type: 'command', regex: /\b(searchgithub|web_search_exa|get_code_context_exa)\b/i, score: 5 },
    ],
  },
  {
    id: 'executing-plans',
    path: '.claude/skills/executing-plans/SKILL.md',
    order: 18,
    contextMode: 'standalone',
    signals: [
      { type: 'prompt', regex: /\b(execute this plan|follow this plan|implementation plan|rollout plan|controlled batches?|review checkpoints?|batch execution|execute in batches)\b/i, score: 8 },
      { type: 'file', regex: /(?:^|\/)(?:plans?\/|roadmap\/)|(?:^|\/).*(?:plan|rollout)\.md$/i, score: 3 },
    ],
  },
  {
    id: 'file-organizer',
    path: '.claude/skills/file-organizer/SKILL.md',
    order: 19,
    contextMode: 'standalone',
    signals: [
      { type: 'prompt', regex: /\b(organize (?:this|my|the)? ?(?:messy )?(?:folder|files|downloads|documents)|dedupe duplicate files|find duplicate files|folder structure cleanup|clean up old files|review my project directories)\b/i, score: 8 },
      { type: 'command', regex: /\b(md5|shasum|du -sh|find .*-type f)\b/i, score: 4 },
    ],
  },
  {
    id: 'pdf',
    path: '.claude/skills/pdf/SKILL.md',
    order: 20,
    contextMode: 'standalone',
    signals: [
      { type: 'prompt', regex: /\b(pdf form|fillable pdf|fill (?:this )?pdf|merge pdfs?|split pdfs?|extract tables? from .*pdf|extract text from .*pdf|read (?:this |the |a )?pdf|open (?:this |the |a )?pdf|analy(?:s|z)e (?:this |the |a )?pdf|annotate (?:this |the |a )?pdf|create pdf|convert .*pdf|pdf extraction|pdf parser|pdf parsing)\b/i, score: 8 },
      { type: 'command', regex: /\b(pdftotext|qpdf|pypdf|pdfplumber|reportlab)\b/i, score: 5 },
      { type: 'file', regex: /\.pdf$/i, score: 5 },
    ],
  },
  {
    id: 'pdf-processing-pro',
    path: '.claude/skills/pdf-processing-pro/SKILL.md',
    order: 22,
    contextMode: 'standalone',
    signals: [
      { type: 'prompt', regex: /\b(production-ready pdf|batch (?:ocr|pdf)|scanned pdfs?|ocr pipeline|complex pdf workflows?|large volumes? of pdfs?|robust error handling|pdf validation)\b/i, score: 9 },
      { type: 'prompt', regex: /\b(ocr|tesseract|confidence scoring|multi-page forms?|table extraction pipeline)\b/i, score: 7 },
      { type: 'command', regex: /\b(analyze_form\.py|fill_form\.py|extract_tables\.py|validate_pdf\.py|tesseract)\b/i, score: 6 },
      { type: 'file', regex: /\.pdf$/i, score: 2 },
    ],
  },
  {
    id: 'pptx',
    path: '.claude/skills/pptx/SKILL.md',
    order: 21,
    contextMode: 'standalone',
    signals: [
      { type: 'prompt', regex: /\b(pptx|powerpoint|presentation deck|speaker notes|slide layout|slide master)\b/i, score: 8 },
      { type: 'command', regex: /\b(markitdown .*\.pptx|html2pptx|pptxgenjs)\b/i, score: 5 },
      { type: 'file', regex: /\.(?:pptx|pptm|ppsx)$/i, score: 5 },
    ],
  },
  {
    id: 'sharing-skills',
    path: '.claude/skills/sharing-skills/SKILL.md',
    order: 23,
    contextMode: 'standalone',
    signals: [
      { type: 'prompt', regex: /\b(contribute this skill upstream|share this skill|open a pr to share|create a pr for this skill|push (?:it|this) and open a pr|contribute skill upstream)\b/i, score: 9 },
      { type: 'prompt', regex: /\b(skill pull request|share skill upstream|upstream repository)\b/i, score: 7 },
      { type: 'command', regex: /\bgh pr create\b|\bgit push\b/i, score: 4 },
      { type: 'file', regex: /(?:^|\/)\.claude\/skills\/[^/]+\/SKILL\.md$/i, score: 3 },
    ],
  },
  {
    id: 'docs-quality',
    path: '.claude/skills/docs-quality/SKILL.md',
    order: 12,
    signals: [
      { type: 'prompt', regex: /\b(docs|documentation|readme|changelog|handoff|worklog|memory|code map|status\.md|tasks\.md|task queue|clean tasks|cleanup tasks|dọn tasks|dọn task)\b/i, score: 4 },
      { type: 'file', regex: /\bdocs\/|readme\.md$|project\.md$|memory\.md$|status\.md$|tasks\.md$|worklog\.md$|code_map\.md$/i, score: 4 },
    ],
  },
  {
    id: 'next-step',
    path: '.claude/skills/next-step/SKILL.md',
    order: 12.1,
    contextMode: 'standalone',
    signals: [
      { type: 'prompt', regex: /\b(what(?:'s| is)? next|next steps?|project status|current status|where are we|continue(?: from)?(?: last session)?|roadmap|status\.md|task queue|tasks\.md|next queued task|pick next task|work from tasks)\b/i, score: 7 },
      { type: 'prompt', regex: /(?<![A-Za-z0-9_])(làm gì tiếp|bước tiếp theo|tiếp theo làm gì|làm tiếp|đang ở đâu|trạng thái project|tình trạng project|task tiếp theo|việc tiếp theo trong tasks)(?![A-Za-z0-9_])/i, score: 7 },
    ],
  },
  {
    id: 'advisor-plan',
    path: '.claude/skills/advisor-plan/SKILL.md',
    order: 12.15,
    contextMode: 'standalone',
    signals: [
      { type: 'prompt', regex: /\b(?:advis[eo]r)(?:'s|s)?\s+(?:\w+\s+){0,3}(?:docs?|documents?|opinions?|feedback|notes?|plans?|roadmaps?|recommendations?|reports?)\b/i, score: 9 },
      { type: 'prompt', regex: /\b(?:turn|convert|translate|break(?: down)?|distill)\b.{0,48}\b(?:roadmap|reference|advis[eo]r|external plan)\b.{0,48}\b(?:into|to)\b.{0,16}\b(?:plan|tasks?|ledger)\b/i, score: 9 },
      { type: 'prompt', regex: /\b(?:roadmap|reference|external plan)\s+(?:material|docs?|documents?)\b.{0,48}\bplan\b/i, score: 9 },
      { type: 'prompt', regex: /\bplan(?:ning)?\s+(?:from|using|based on|per|according to)\b.{0,48}\b(?:reference|roadmap|advis[eo]r|external|document)\b/i, score: 9 },
      { type: 'prompt', regex: /\b(?:replan|re-plan|plan again)\b.{0,60}\b(?:advis[eo]r|feedback|documents?|reference|roadmap)\b/i, score: 7 },
      { type: 'prompt', regex: /\b(?:planning[- ]only|plan[- ]only|plan (?:any|this|the|a) (?:task|feature|work).{0,48}(?:do not|don't|without|never) implement\w*)\b/i, score: 7 },
      { type: 'prompt', regex: /\bplan\s+(?:this|these|the following)\s+(?:task|tasks|work|request|feature)\b/i, score: 7 },
      { type: 'prompt', regex: /(?<![A-Za-z0-9_])(?:lập kế hoạch|lap ke hoach|lên kế hoạch|len ke hoach)\s+cho\s+(?:task|việc|viec|tính năng|tinh nang|yêu cầu|yeu cau|feature)(?![A-Za-z0-9_])/i, score: 7 },
      { type: 'prompt', regex: /(?<![A-Za-z0-9_])(?:lập kế hoạch|lap ke hoach|lên lại kế hoạch|len lai ke hoach|lên kế hoạch lại|len ke hoach lai).{0,60}(?:tài liệu|tai lieu|tư vấn|tu van|advisor|tham khảo|tham khao|roadmap)/i, score: 9 },
      { type: 'prompt', regex: /(?<![A-Za-z0-9_])(?:tài liệu tư vấn|tai lieu tu van|tư vấn của advisor|tu van cua advisor|lên lại kế hoạch|len lai ke hoach|lập kế hoạch cho bất kỳ task nào|lap ke hoach cho bat ky task nao)/i, score: 7 },
    ],
  },
  {
    id: 'update-status',
    path: '.claude/skills/update-status/SKILL.md',
    order: 12.2,
    contextMode: 'standalone',
    signals: [
      { type: 'prompt', regex: /\b(update|refresh|write|sync|record|capture|summari[sz]e).{0,48}\b(status\.md|project status|current state|next candidates?|session state)\b/i, score: 9 },
      { type: 'prompt', regex: /\b(status\.md|project status).{0,48}\b(update|refresh|write|sync|record|capture|summari[sz]e)\b/i, score: 9 },
      { type: 'prompt', regex: /\b(wrap up|handoff|end(?:ing)? this session|session summary|before final)\b/i, score: 7 },
      { type: 'prompt', regex: /\b(cập nhật|ghi lại|tổng kết|chốt session|bàn giao).{0,48}\b(status|trạng thái|việc tiếp theo)\b/i, score: 9 },
    ],
  },
  {
    id: 'repo-maintenance',
    path: '.claude/skills/repo-maintenance/SKILL.md',
    order: 13,
    signals: [
      { type: 'prompt', regex: /\b(stale|refresh|cleanup|reinstall|maintenance|workspace drift|index freshness|out of date)\b/i, score: 4 },
      { type: 'command', regex: /\bukit install\b|\brefresh-index\.mjs\b|\bbuild-index\.mjs\b/i, score: 3 },
      { type: 'file', regex: /\.claude\/|\.codex\/|\.antigravity\/|\.omp\//i, score: 1 },
    ],
  },
  {
    id: 'delivery',
    path: '.claude/skills/delivery/SKILL.md',
    order: 14,
    signals: [
      { type: 'prompt', regex: /\b(implement|build|create|add|ship|deliver|refactor|integrat(?:e|ion)|scaffold|feature)\b/i, score: 2 },
    ],
  },
  {
    id: 'project-intelligence',
    path: '.claude/skills/project-intelligence/SKILL.md',
    order: 20.4,
    signals: [
      { type: 'prompt', regex: /\b(?:(?:full|complete|comprehensive|whole|entire|end-to-end)\s+(?:technical\s+)?(?:documentation|description|docs|architecture(?:\s+doc(?:ument)?)?|overview)\s+(?:of|for)\s+(?:this|the|our|my)\s+(?:project|repo(?:sitory)?|codebase|system)|(?:project|technical|architecture)\s+(?:documentation|docs?|description)\s+(?:versions?|snapshots?)|(?:send|give|hand(?:\s+it)?\s+(?:over|off)?)\s+(?:it\s+)?to\s+(?:another|a\s+different|an?\s+(?:external|independent))\s+(?:ai|agent|llm|model|reviewer|advisor)|(?:explain|describe|document)\s+(?:the\s+)?(?:(?:complete|whole|entire|full|existing|current)\s+){1,2}(?:project\s+)?(?:architecture|implementation|codebase|system)|(?:update|refresh|regenerate|sync)\s+(?:the\s+)?(?:project|technical|architecture)\s+(?:documentation|docs?|description)|(?:save|create|take|preserve)\s+(?:a\s+)?(?:new\s+)?(?:version|snapshot)\s+of\s+(?:the\s+)?(?:technical\s+|project\s+|architecture\s+)?(?:documentation|docs?|description)|compare\s+(?:these|the|two|multiple|several)?\s*(?:project\s+|technical\s+|architecture\s+)?(?:documentation|doc|docs|description|snapshot)s?\s+(?:versions?|snapshots?)|how\s+(?:this|the|our)\s+(?:project|codebase|architecture|system)\s+(?:has\s+)?(?:changed|evolved)|(?:refactor(?:ing)?)\b.{0,40}\b(?:actually|really)\s+improved?\s+(?:the\s+)?(?:project|architecture|codebase)|architectur(?:e|al)\s+regressions?|(?:newly\s+introduced|new)\s+technical\s+debt|(?:technical|architecture|project)\s+(?:documentation|docs?)\s+(?:is\s+)?(?:still\s+)?(?:accurate|up[- ]to[- ]date|current|valid)|documentation\s+drift|project\s+intelligence)\b|(?:tài liệu|tai lieu)\s+(?:kỹ thuật|ky thuat|kiến trúc|kien truc|dự án|du an)|(?:mô tả|mo ta|giải thích|giai thich|phân tích|phan tich)\s+(?:toàn bộ|toan bo|đầy đủ|day du|chi tiết|chi tiet)\s+(?:kiến trúc|kien truc|dự án|du an|hệ thống|he thong|project|codebase)|(?:gửi|gui|chuyển|chuyen)\s+(?:cho\s+)?(?:một\s+|mot\s+)?(?:ai|agent|model|llm)\s+(?:khác|khac)|(?:so sánh|so sanh)\s+(?:các\s+|cac\s+|hai\s+|2\s+)?(?:phiên bản|phien ban|bản|ban|snapshot)\s+(?:tài liệu|tai lieu|mô tả|mo ta)|(?:dự án|du an|kiến trúc|kien truc)\s+(?:đã\s+|da\s+)?(?:thay đổi|thay doi|tiến hóa|tien hoa)\s+(?:thế nào|the nao|ra sao|như thế nào|nhu the nao)|refactor\b.{0,40}(?:có thực sự|co thuc su|thực sự|thuc su)\s+(?:cải thiện|cai thien|tốt hơn|tot hon)|(?:hồi quy|hoi quy)\s+(?:kiến trúc|kien truc)|(?:nợ kỹ thuật|no ky thuat)\s+(?:mới|moi)/i, score: 7 },
    ],
  },
  {
    id: 'technical-intelligence',
    path: '.claude/skills/technical-intelligence/SKILL.md',
    order: 20.5,
    // Dropped from routing only when techIntel.autoRoute is explicitly false in .ukit/storage/config.json (default on).
    requiresConfig: 'techIntel.autoRoute',
    signals: [
      { type: 'prompt', regex: /\b(reverse[- ]engineer\w*|decompil\w+|disassembl\w+|asar|minified|compiled binary|built (?:package|bundle|artifact)|shipped (?:bundle|artifact|binary)|dependency internals|compare (?:two |the )?(?:builds|versions)|(?:new|latest|newer) version (?:changed?|changes|broke|breaks) (?:the )?behaviou?r|behaves? differently (?:than|from) (?:the )?docs|how (?:does|do) (?:this|the) (?:app|package|binary|library|dependency|bundle) (?:really|actually|truly) work|what (?:exactly )?is (?:inside )?(?:(?:this |the )?(?:binary|executable)(?=\s*(?:[?.,!:;]|$|(?:and|at|in|file|does|do)\b))|bin\/[\w.-]+)|(?:toolchain|compiler) version (?:it|this|that) was built with)\b|(?:thực sự|thật sự|thuc su|that su) (?:hoạt động|hoat dong)|phân tích (?:package|bundle|file|app|binary) (?:đã )?build|(?:khác|khac) (?:với|voi) (?:tài liệu|tai lieu|docs)|(?:phiên bản|phien ban) mới (?:đổi|thay đổi|doi|thay doi) (?:hành vi|hanh vi)|so sánh (?:hai|2) (?:bản )?build|tìm nguyên nhân thật sự/i, score: 5 },
      { type: 'file', regex: /\.asar(?:\.unpacked)?(?:\/|$)|(?:^|\/)(?:dist|build)\/[^/]+\.(?:min\.)?js$/i, score: 3 },
    ],
  },
  {
    id: 'canvas-design',
    path: '.claude/skills/canvas-design/SKILL.md',
    order: 17,
    contextMode: 'standalone',
    signals: [
      { type: 'prompt', regex: /\b(poster|artwork|visual art|cover art|album cover|flyer|museum-quality|static png|static pdf|print-ready|art print|campaign poster)\b/i, score: 8 },
      { type: 'prompt', regex: /\b(canvas|graphic design|design a poster|design an artwork)\b/i, score: 6 },
    ],
  },
];

// ---- Custom (user-authored) skills ----
// Retired skill ids (fail-open: the table only exists beside the installed router).
function retiredSkillIds() {
  try {
    const parsed = JSON.parse(readFileSync(new URL('./lib/skill-tombstones.json', import.meta.url), 'utf8'));
    return parsed && parsed.skills && typeof parsed.skills === 'object' ? parsed.skills : {};
  } catch {
    return {};
  }
}

export const MAX_CUSTOM_SKILLS = 32;
const MAX_HEAD_BYTES = 8192;
const MAX_TRIGGERS = 16;
const SKILL_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

const escapeRe = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function unquote(value) {
  return String(value).trim().replace(/^(['"])(.*)\1$/, '$2').trim();
}

// Returns the explicit trigger phrases from a SKILL.md head, or [] (no frontmatter / no triggers key).
export function parseSkillTriggers(text) {
  const match = /^﻿?---\r?\n([\s\S]*?)\r?\n---/.exec(String(text ?? ''));
  if (!match) return [];
  const lines = match[1].split(/\r?\n/);
  const idx = lines.findIndex((line) => /^triggers\s*:/.test(line));
  if (idx < 0) return [];
  const raw = [];
  const inline = lines[idx].replace(/^triggers\s*:/, '').trim();
  if (inline.startsWith('[')) {
    raw.push(...inline.replace(/^\[|\]$/g, '').split(','));
  } else if (inline === '') {
    for (const line of lines.slice(idx + 1)) {
      const item = /^\s+-\s+(.*)$/.exec(line);
      if (!item) break;
      raw.push(item[1]);
    }
  }
  return [...new Set(raw.map(unquote).filter((t) => t.length >= 2 && t.length <= 60))].slice(0, MAX_TRIGGERS);
}

// Custom skill ids = skill dirs not in the managed catalog and not retired. Sorted, capped.
export async function listCustomSkillIds(projectRoot, catalogIds = []) {
  let dirents;
  try {
    dirents = await fs.readdir(path.join(projectRoot, '.claude', 'skills'), { withFileTypes: true });
  } catch {
    return [];
  }
  const managed = new Set(catalogIds);
  const retired = retiredSkillIds();
  return dirents
    .filter((d) => (d.isDirectory() || d.isSymbolicLink()) && SKILL_ID_RE.test(d.name)
      && !managed.has(d.name) && !Object.hasOwn(retired, d.name))
    .map((d) => d.name)
    .sort()
    .slice(0, MAX_CUSTOM_SKILLS);
}

// An owner skill without `triggers:` still routes, but only on evidence that names it: its compound id (as written or
// with every word of it in the prompt) or a file path its description mentions. Loose description words never route.
function derivedSkillSignals(id, head) {
  const signals = [];
  const words = id.toLowerCase().split(/[-_.]+/).filter((w) => w.length >= 3);
  if (words.length >= 2) signals.push({ type: 'prompt', regex: new RegExp(`^${words.map((w) => `(?=[\\s\\S]*(?<![\\p{L}\\d])${escapeRe(w)}(?![\\p{L}\\d]))`).join('')}`, 'iu'), score: 6 });
  const description = /^description\s*:([\s\S]*?)(?=^[\w-]+\s*:|^---)/m.exec(head)?.[1] ?? '';
  const files = [...new Set(description.match(/[\w@.-]+(?:\/[\w@.-]+)+\.\w{1,8}\b/g) ?? [])].slice(0, MAX_TRIGGERS);
  if (files.length) signals.push({ type: 'prompt', regex: new RegExp(`(?<![\\w/-])(?:${files.map((f) => escapeRe(f.toLowerCase())).join('|')})(?![\\w-])`, 'i'), score: 6 });
  return signals;
}

// Route entries (same shape as ROUTE_CATALOG) for custom skills: declared triggers, else the name/file signals above.
export async function loadCustomSkillEntries(projectRoot, catalogIds = []) {
  const ids = await listCustomSkillIds(projectRoot, catalogIds);
  const entries = [];
  for (const id of ids) {
    const rel = `.claude/skills/${id}/SKILL.md`;
    let head;
    try {
      const handle = await fs.open(path.join(projectRoot, rel), 'r');
      try {
        const buf = Buffer.alloc(MAX_HEAD_BYTES);
        const { bytesRead } = await handle.read(buf, 0, MAX_HEAD_BYTES, 0);
        head = buf.subarray(0, bytesRead).toString('utf8');
      } finally {
        await handle.close();
      }
    } catch {
      continue;
    }
    const triggers = parseSkillTriggers(head);
    if (triggers.length === 0) {
      const signals = derivedSkillSignals(id, head);
      if (signals.length) entries.push({ id, path: rel, order: 100 + entries.length, contextMode: 'indexed', custom: true, signals });
      continue;
    }
    // Declared triggers route; the bare directory id joins them only when it is a compound name (a-b / a_b):
    // a short single-word id like `api` would fire on any prose that mentions the word.
    const phrases = [...new Set([...(/[-_]/.test(id) ? [id] : []), ...triggers])]
      .map((t) => escapeRe(t.toLowerCase()).replace(/\s+/g, '\\s+'));
    entries.push({
      id,
      path: rel,
      order: 100 + entries.length,
      contextMode: 'indexed',
      custom: true,
      signals: [{ type: 'prompt', regex: new RegExp(`(?<![\\w-])(?:${phrases.join('|')})(?![\\w-])`, 'i'), score: 6 }],
    });
  }
  return entries;
}
