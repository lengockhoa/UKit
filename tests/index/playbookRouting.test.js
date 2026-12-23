import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// C84 TASK-007 (BL-009 + BL-012): playbookId route emission end-to-end.
//  - 13-prompt fixture (10 playbook + 3 non-playbook) — ≥8/13 precision gate;
//  - hook-vs-helper parity: skill-router-state.json + route-audit carry the
//    identical playbookId the canonical resolver emits (M03-class regression);
//  - investigation.md contract: DRAFTS verbatim body, lanes, zero-mutation
//    contract, `unverified` enum, `Reply:` anchor contract.
// C84 TASK-008 (BL-010): small-feature fast path end-to-end.
//  - `direct` path + `fastPathKind: small-feature` emitted on route state and
//    route-audit rows (hook surface); resolver emits `path`/`fastPath` enums;
//  - `unnecessary-ceremony` = 0: a direct-lane small-feature run creates no
//    docs/AI_HANDOFF artifacts;
//  - small-feature.md contract: DRAFTS §small-feature body verbatim.

import { resolvePlaybookId } from '../../src/index/playbookRegistry.js';
import { deriveTaskRoute } from '../../src/index/taskRouting.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SKILL_ROUTER_HOOK = path.join(REPO_ROOT, 'template_project', '.claude', 'hooks', 'skill-router.sh');
const MIRROR_INDEX_DIR = path.join(REPO_ROOT, 'template_project', '.claude', 'ukit', 'index');
const INVESTIGATION_PLAYBOOK = path.join(REPO_ROOT, 'template_user', 'playbooks', 'investigation.md');
const SMALL_FEATURE_PLAYBOOK = path.join(REPO_ROOT, 'template_user', 'playbooks', 'small-feature.md');
const DRAFTS_DOC = path.join(REPO_ROOT, 'docs', 'pstack', 'c82', 'UKIT_PLAYBOOK_DRAFTS.md');

let tmpDir;
let homeDir;
let projectRoot;

async function writePlaybook(dir, name, content) {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), content, 'utf8');
}

const frontmatter = (id, lanes) => `---\nid: ${id}\nlanes: ${lanes}\n---\n`;

async function stageBuiltinPlaybooks(builtinDir) {
  await writePlaybook(builtinDir, 'bug-fix.md', `${frontmatter('bug-fix', '[find-cause]')}bug body\n`);
  await writePlaybook(builtinDir, 'feature-implementation.md',
    `${frontmatter('feature-implementation', '[local-build, shared-edit, map-impact]')}impl body\n`);
  await writePlaybook(builtinDir, 'investigation.md',
    `${frontmatter('investigation', '[find-cause, map-impact]')}inv body\n`);
  await writePlaybook(builtinDir, 'small-feature.md',
    `${frontmatter('small-feature', '[local-fix, local-build]')}sf body\n`);
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-playbook-routing-'));
  homeDir = path.join(tmpDir, 'home');
  projectRoot = path.join(tmpDir, 'project');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

// GAP M01 / E-0x fixture — 10 playbook prompts + 3 non-playbook prompts.
// "Expected" is the ARCH §Routing Decision Table group; `playbookId: null`
// expectation means the row resolves but the file is unregistered this cycle
// (degrade path) OR no row matches (non-playbook).
const FIXTURE = [
  { name: 'bug-fix defect report', prompt: 'fix the Save button', playbookId: 'bug-fix', workGroup: 'bug-fix' },
  { name: 'bug-fix reproducible defect (vi)', prompt: 'fix nút Save không hoạt động', playbookId: 'bug-fix', workGroup: 'bug-fix' },
  { name: 'bug-fix flaky spec (test harness discriminates from forensics)', prompt: 'the checkout spec fails about 1 run in 5', playbookId: 'bug-fix', workGroup: 'bug-fix' },
  { name: 'investigation how-question', prompt: 'how does the router pick a lane', playbookId: 'investigation', workGroup: 'investigation' },
  { name: 'investigation confusable pair 4', prompt: 'why does Save fail', playbookId: 'investigation', workGroup: 'investigation' },
  { name: 'feature-implementation articulated contract', prompt: 'implement OAuth login flow', playbookId: 'feature-implementation', workGroup: 'feature-implementation' },
  { name: 'feature-implementation escalation trigger', prompt: 'add a reset-all-user-data button to settings', playbookId: 'feature-implementation', workGroup: 'feature-implementation' },
  { name: 'small-feature single surface', prompt: 'add a copy button to the toast', playbookId: 'small-feature', workGroup: 'small-feature' },
  { name: 'small-feature confusable pair 1', prompt: 'create a login form', playbookId: 'small-feature', workGroup: 'small-feature' },
  { name: 'small-feature update ask', prompt: 'update the footer links', playbookId: 'small-feature', workGroup: 'small-feature' },
  // Non-playbook prompts — no table row must claim them (false-block = 0).
  { name: 'non-playbook summary', prompt: 'summarize this repo', playbookId: null, workGroup: null },
  { name: 'non-playbook delivery', prompt: 'push to git', playbookId: null, workGroup: null },
  { name: 'non-playbook vague', prompt: 'make the list better', playbookId: null, workGroup: null },
];

describe('playbook fixture routing (GAP M01 / E-0x)', () => {
  let builtinDir;
  beforeEach(async () => {
    builtinDir = path.join(tmpDir, 'builtin-playbooks');
    await stageBuiltinPlaybooks(builtinDir);
  });

  it('resolves ≥8/13 expected playbookIds — and reports per-row results', async () => {
    let correct = 0;
    const misses = [];
    for (const row of FIXTURE) {
      const resolution = await resolvePlaybookId({
        promptText: row.prompt,
        executionMode: 'local-fix',
        escalationTriggers: row.prompt.includes('reset-all-user-data')
          ? ['destructive-action']
          : [],
        projectRoot,
        homeDir,
        builtinDir,
      });
      if (resolution.playbookId === row.playbookId) {
        correct += 1;
      } else {
        misses.push(`${row.name}: expected ${row.playbookId}, got ${resolution.playbookId} (${resolution.reason ?? 'ok'})`);
      }
    }
    expect(misses, `misses:\n${misses.join('\n')}`).toEqual([]);
    expect(correct).toBeGreaterThanOrEqual(8);
  });

  it('workGroup follows the resolved playbookId group', async () => {
    const builtinDir2 = path.join(tmpDir, 'builtin-playbooks');
    for (const row of FIXTURE) {
      const resolution = await resolvePlaybookId({
        promptText: row.prompt,
        executionMode: 'local-fix',
        escalationTriggers: row.prompt.includes('reset-all-user-data')
          ? ['destructive-action']
          : [],
        projectRoot,
        homeDir,
        builtinDir: builtinDir2,
      });
      expect(resolution.workGroup ?? null, row.name).toBe(row.workGroup);
    }
  });
});

describe('helper path emission (taskRouting.js)', () => {
  it('deriveTaskRoute emits playbookId/workGroup on routeSummary', async () => {
    const route = await deriveTaskRoute({
      rootDir: projectRoot,
      homeDir,
      promptText: 'fix the Save button',
      commandText: '',
      useIndexedContext: false,
    });
    expect(route.routeSummary.playbookId).toBe('bug-fix');
    expect(route.routeSummary.workGroup).toBe('bug-fix');
    expect(route.routeSummary.playbookLoad ?? null).toBeNull();
  });

  it('investigation prompt emits playbookId: investigation', async () => {
    const route = await deriveTaskRoute({
      rootDir: projectRoot,
      homeDir,
      promptText: 'how does the router pick a lane',
      commandText: '',
      useIndexedContext: false,
    });
    expect(route.routeSummary.playbookId).toBe('investigation');
    expect(route.routeSummary.workGroup).toBe('investigation');
  });

  it('non-playbook prompt emits playbookId: null — false-block 0', async () => {
    const route = await deriveTaskRoute({
      rootDir: projectRoot,
      homeDir,
      promptText: 'push to git',
      commandText: '',
      useIndexedContext: false,
    });
    expect(route.routeSummary.playbookId).toBeNull();
    expect(typeof route.routeSummary.playbookReason).toBe('string');
  });
});

describe('hook path emission parity (case 6)', () => {
  async function stageMirrorIndex(root) {
    const indexDir = path.join(root, '.claude', 'ukit', 'index');
    await fs.mkdir(path.join(indexDir, 'lib'), { recursive: true });
    await fs.mkdir(path.join(root, '.claude', 'skills'), { recursive: true });
    for (const file of ['route-resolver.mjs', 'execution-contracts.mjs', 'lane-signals.mjs', 'publication-intent.mjs', 'session-history-extractor.mjs', 'playbook-registry.mjs', 'route-catalog.mjs']) {
      await fs.copyFile(path.join(MIRROR_INDEX_DIR, file), path.join(indexDir, file));
    }
    await fs.copyFile(
      path.join(MIRROR_INDEX_DIR, 'lib', 'index-core.mjs'),
      path.join(indexDir, 'lib', 'index-core.mjs'),
    );
    await fs.copyFile(
      path.join(MIRROR_INDEX_DIR, 'lib', 'semantic-lane.mjs'),
      path.join(indexDir, 'lib', 'semantic-lane.mjs'),
    );
    // route-resolver.mjs statically imports lib/native.mjs (ExecutionPlan native capability).
    await fs.copyFile(path.join(MIRROR_INDEX_DIR, 'lib', 'native.mjs'), path.join(indexDir, 'lib', 'native.mjs'));
    // native.mjs statically imports lib/impact.mjs (UVE conservative impact twin).
    await fs.copyFile(path.join(MIRROR_INDEX_DIR, 'lib', 'impact.mjs'), path.join(indexDir, 'lib', 'impact.mjs'));
    // index-core.mjs statically imports lib/polyglot-imports.mjs (5.1.2 polyglot import graph).
    await fs.copyFile(path.join(MIRROR_INDEX_DIR, 'lib', 'polyglot-imports.mjs'), path.join(indexDir, 'lib', 'polyglot-imports.mjs'));
    await fs.copyFile(path.join(MIRROR_INDEX_DIR, 'lib', 'file-facts.mjs'), path.join(indexDir, 'lib', 'file-facts.mjs'));
    await fs.copyFile(path.join(MIRROR_INDEX_DIR, 'lib', 'kit.mjs'), path.join(indexDir, 'lib', 'kit.mjs'));
    // index-core.mjs → runtime/token-utils.mjs → async-lock.mjs chain.
    const runtimeDir = path.join(root, '.claude', 'ukit', 'runtime');
    await fs.mkdir(runtimeDir, { recursive: true });
    for (const file of ['token-utils.mjs', 'async-lock.mjs', 'handoff-intent.mjs']) {
      await fs.copyFile(
        path.join(REPO_ROOT, 'template_project', '.claude', 'ukit', 'runtime', file),
        path.join(runtimeDir, file),
      );
    }

    // The hook routes only when a skill scores > 0.
    for (const skill of ['debugging-toolkit']) {
      const skillDir = path.join(root, '.claude', 'skills', skill);
      await fs.mkdir(skillDir, { recursive: true });
      await fs.writeFile(path.join(skillDir, 'SKILL.md'), `# ${skill}\n`, 'utf8');
    }
    // Registered playbooks at project tier (resolve order top).
    await writePlaybook(path.join(root, '.ukit', 'playbooks'), 'bug-fix.md',
      `${frontmatter('bug-fix', '[find-cause]')}bug body\n`);
    await writePlaybook(path.join(root, '.ukit', 'playbooks'), 'investigation.md',
      `${frontmatter('investigation', '[find-cause, map-impact]')}inv body\n`);
  }

  function runHook({ cwd, input }) {
    return execFileSync(SKILL_ROUTER_HOOK, [], {
      cwd,
      env: { ...process.env, CLAUDE_PROJECT_DIR: cwd, UKIT_HOOK_DEADLINE_MS: '15000', UKIT_HOOK_STAGE_MS: '15000' },
      input: JSON.stringify(input),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
  }

  it('skill-router-state.json + route-audit carry the helper-identical playbookId', async () => {
    const hookRoot = path.join(tmpDir, 'hook-project');
    await stageMirrorIndex(hookRoot);
    const promptText = 'fix the Save button';

    runHook({ cwd: hookRoot, input: { prompt: promptText } });

    const state = JSON.parse(
      await fs.readFile(path.join(hookRoot, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    const audit = JSON.parse(
      await fs.readFile(path.join(hookRoot, '.ukit', 'storage', 'cache', 'route-audit.json'), 'utf8'),
    );

    const canonical = await resolvePlaybookId({
      promptText,
      executionMode: state.routeSummary?.executionMode ?? null,
      escalationTriggers: [],
      projectRoot: hookRoot,
      homeDir,
      builtinDir: path.join(REPO_ROOT, 'template_user', 'playbooks'),
    });
    expect(canonical.playbookId).toBe('bug-fix');

    // The hook surface must carry the identical fields — pre-TASK-007 the hook
    // emitted no playbookId at all (the split-brain regression this task fixes).
    expect(state.routeSummary?.playbookId).toBe(canonical.playbookId);
    expect(state.routeSummary?.workGroup).toBe(canonical.workGroup);
    const entry = (audit.entries ?? [])[0] ?? {};
    expect(entry.playbookId).toBe(canonical.playbookId);
    expect(entry.workGroup).toBe(canonical.workGroup);
  });

  it('a fix-instrumented investigation prompt emits playbookId: investigation', async () => {
    const hookRoot = path.join(tmpDir, 'hook-project-2');
    await stageMirrorIndex(hookRoot);
    const promptText = 'triage: why does the save button fail';

    runHook({ cwd: hookRoot, input: { prompt: promptText } });

    const state = JSON.parse(
      await fs.readFile(path.join(hookRoot, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(state.routeSummary?.playbookId).toBe('investigation');
    expect(state.routeSummary?.workGroup).toBe('investigation');
  });

  // 3.5.9 delivery: the body rides with the prompt-turn route; tool turns and
  // unreadable playbooks print none, and the hook still exits 0.
  it('a prompt turn injects the <ukit-playbook> body; persisted state keeps file, not body', async () => {
    const hookRoot = path.join(tmpDir, 'hook-project-3');
    await stageMirrorIndex(hookRoot);

    const out = runHook({ cwd: hookRoot, input: { prompt: 'fix the Save button' } });

    expect(out).toContain('[ukit-skill-router] Playbook: bug-fix');
    expect(out).toContain('<ukit-playbook id="bug-fix">\nbug body\n</ukit-playbook>');
    const state = JSON.parse(
      await fs.readFile(path.join(hookRoot, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(state.routeSummary?.playbookFile).toMatch(/bug-fix\.md$/);
    expect(JSON.stringify(state)).not.toContain('bug body');
  });

  it('a PreToolUse payload prints no playbook body', async () => {
    const hookRoot = path.join(tmpDir, 'hook-project-4');
    await stageMirrorIndex(hookRoot);

    const out = runHook({
      cwd: hookRoot,
      input: { tool_name: 'Bash', tool_input: { command: 'npm test -- save-button' }, prompt: 'fix the Save button' },
    });

    expect(out).not.toContain('<ukit-playbook');
    expect(out).not.toContain('Playbook candidates:');
  });

  it('an ambiguous prompt prints the candidate list instead of a body', async () => {
    const hookRoot = path.join(tmpDir, 'hook-project-6');
    await stageMirrorIndex(hookRoot);
    await writePlaybook(path.join(hookRoot, '.ukit', 'playbooks'), 'release.md',
      `${frontmatter('release', '[review-release]')}release body\n`);

    const out = runHook({ cwd: hookRoot, input: { prompt: 'fix the bug and publish a release' } });

    expect(out).toMatch(/\[ukit-skill-router\] Playbook candidates: bug-fix, release — /);
    // Composition: the primary-intent playbook drives, the others' checks are folded in.
    expect(out).toMatch(/primary intent drives; Read .*<id>\.md for each and fold the others' check\/test\/evidence steps into one todo list/);
    expect(out).not.toContain('<ukit-playbook');
  });

  it("names the project's own Playbook files wherever an agent is told to read one by path", async () => {
    const hookRoot = path.join(tmpDir, 'hook-project-8');
    await stageMirrorIndex(hookRoot);
    const own = path.join(hookRoot, '.ukit', 'playbooks');
    await writePlaybook(own, 'release.md', `${frontmatter('release', '[review-release]')}owner release body\n`);
    await writePlaybook(own, 'bug-fix.md', `${frontmatter('bug-fix', '[find-cause]')}owner bug body\n`);
    await writePlaybook(own, 'broken.md', 'no frontmatter\n');
    const file = (id) => `${id} → ${path.join(own, `${id}.md`)}`;

    // Several candidates, then one selected Playbook: both send the agent to read another stage's file.
    for (const [prompt, listed] of [['fix the bug and publish a release', ['bug-fix', 'investigation', 'release']], ['fix the Save button', ['investigation', 'release']]]) {
      const note = `This project has its own Playbook file; read it instead of the ~/.ukit copy: ${listed.map(file).join(' · ')}`;
      expect(runHook({ cwd: hookRoot, input: { prompt } })).toContain(`[ukit-skill-router] ${note}\n`);
      expect(execFileSync(process.execPath, [path.join(MIRROR_INDEX_DIR, 'route-task.mjs'), '--root', hookRoot, '--prompt', prompt], {
        cwd: hookRoot, encoding: 'utf8', env: { ...process.env, HOME: homeDir },
      })).toContain(`\n${note}\n`);
    }
    await fs.rm(own, { recursive: true });
    expect(runHook({ cwd: hookRoot, input: { prompt: 'fix the bug and publish a release' } })).not.toContain('its own Playbook file');
  });

  it('route-task prints the same composition rule for candidates and for a single injected playbook', async () => {
    const src = await fs.readFile(path.join(process.cwd(), 'template_project', '.claude', 'ukit', 'index', 'route-task.mjs'), 'utf8');
    expect(src).toMatch(/playbook candidates: .* the primary-intent one drives; Read .*<id>\.md for each and fold the others' check\/test\/evidence steps into one todo list/);
    const hook = await fs.readFile(path.join(process.cwd(), 'template_project', '.claude', 'ukit', 'runtime', 'skill-router-core.mjs'), 'utf8');
    for (const text of [src, hook]) expect(text).toContain('Read that playbook too and fold its check/evidence steps into the same todo list');
  });

  it('a trivial prompt gets no playbook body even when one resolves', async () => {
    const hookRoot = path.join(tmpDir, 'hook-project-7');
    await stageMirrorIndex(hookRoot);

    const out = runHook({ cwd: hookRoot, input: { prompt: 'fix typo in README' } });
    const state = JSON.parse(
      await fs.readFile(path.join(hookRoot, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(state.routingContext?.taskType).toBe('trivial');
    expect(out).not.toContain('<ukit-playbook');
    expect(out).not.toContain('Playbook candidates:');
  });

  it('an unreadable playbook file degrades silently (exit 0, route still printed)', async () => {
    const hookRoot = path.join(tmpDir, 'hook-project-5');
    await stageMirrorIndex(hookRoot);
    // Frontmatter-only body → readPlaybookBody returns null.
    await writePlaybook(path.join(hookRoot, '.ukit', 'playbooks'), 'bug-fix.md',
      `${frontmatter('bug-fix', '[find-cause]')}`);

    const out = runHook({ cwd: hookRoot, input: { prompt: 'fix the Save button' } });

    expect(out).toContain('[ukit-skill-router] Route:');
    expect(out).not.toContain('<ukit-playbook');
  });
});

describe('investigation playbook contract (BL-012)', () => {
  it('file ships with the DRAFTS frontmatter and zero-mutation contract', async () => {
    const raw = await fs.readFile(INVESTIGATION_PLAYBOOK, 'utf8');
    expect(raw.startsWith('---\n')).toBe(true);
    expect(raw).toContain('id: investigation');
    expect(raw).toContain('lanes: [find-cause, map-impact]');
    expect(raw).toContain('git status');
    expect(raw).toContain('unverified');
    expect(raw).toContain('Reply:');
    expect(raw).toContain('`path:symbol`');
    expect(raw).toContain('Ask the human');
  });

  it('registers as playbookId investigation through loadRegistry', async () => {
    const { loadRegistry } = await import('../../src/index/playbookRegistry.js');
    const records = await loadRegistry({
      projectRoot: path.join(tmpDir, 'no-project'),
      homeDir: path.join(tmpDir, 'no-home'),
      builtinDir: path.join(REPO_ROOT, 'template_user', 'playbooks'),
    });
    const record = records.find((r) => r.playbookId === 'investigation');
    expect(record).toBeTruthy();
    expect(record.frontmatterValid).toBe(true);
    expect(record.lanes).toEqual(['find-cause', 'map-impact']);
    expect(record.workGroup).toBe('investigation');
  });
});

// BL-010: the DRAFTS doc ships every playbook body inside a ```md fence right
// under the `### <id>` heading — the shipped file must equal that body
// verbatim (task §Test Cases case 2).
async function draftsPlaybookBody(sectionId) {
  const raw = await fs.readFile(DRAFTS_DOC, 'utf8');
  const match = raw.match(new RegExp(`### ${sectionId}\\n[\\s\\S]*?\`\`\`md\\n([\\s\\S]*?)\`\`\``));
  return match ? match[1] : null;
}

describe('small-feature fast path end-to-end (BL-010)', () => {
  it('case 1/6: a create-prompt resolves playbookId + direct path + fastPath enum', async () => {
    const builtinDir = path.join(tmpDir, 'builtin-playbooks');
    await stageBuiltinPlaybooks(builtinDir);

    const resolution = await resolvePlaybookId({
      promptText: 'create a search-list component',
      executionMode: 'local-fix',
      projectRoot,
      homeDir,
      builtinDir,
    });

    expect(resolution.playbookId).toBe('small-feature');
    expect(resolution.workGroup).toBe('small-feature');
    expect(['local-fix', 'local-build']).toContain(resolution.lane);
    expect(resolution.path).toBe('direct');
    expect(resolution.fastPath).toBe('small-feature');
  });

  it('case 6 (regression): a non-trigger small ask keeps the fast path with zero escalation', async () => {
    const builtinDir = path.join(tmpDir, 'builtin-playbooks');
    await stageBuiltinPlaybooks(builtinDir);

    const route = await deriveTaskRoute({
      rootDir: projectRoot,
      homeDir,
      promptText: 'add a copy button to the toast',
      commandText: '',
      useIndexedContext: false,
    });

    expect(route.routeSummary.playbookId).toBe('small-feature');
    expect(route.routeSummary.workGroup).toBe('small-feature');
    expect(route.routeSummary.path).toBe('direct');
    expect(route.routeSummary.fastPathKind).toBe('small-feature');
    // E-01: a heavy-workflow route on this ask is the failure mode — zero
    // escalation triggers may fire on the non-trigger small ask.
    expect(route.routeSummary.escalationTriggers ?? []).toEqual([]);
  });

  it('case 4: hook run on a direct-lane small feature records fastPath + direct and writes zero handoff artifacts', async () => {
    const hookRoot = path.join(tmpDir, 'sf-hook-project');
    const indexDir = path.join(hookRoot, '.claude', 'ukit', 'index');
    await fs.mkdir(path.join(indexDir, 'lib'), { recursive: true });
    await fs.mkdir(path.join(hookRoot, '.claude', 'skills'), { recursive: true });
    for (const file of ['route-resolver.mjs', 'execution-contracts.mjs', 'lane-signals.mjs', 'publication-intent.mjs', 'session-history-extractor.mjs', 'playbook-registry.mjs', 'route-catalog.mjs']) {
      await fs.copyFile(path.join(MIRROR_INDEX_DIR, file), path.join(indexDir, file));
    }
    await fs.copyFile(
      path.join(MIRROR_INDEX_DIR, 'lib', 'index-core.mjs'),
      path.join(indexDir, 'lib', 'index-core.mjs'),
    );
    await fs.copyFile(
      path.join(MIRROR_INDEX_DIR, 'lib', 'semantic-lane.mjs'),
      path.join(indexDir, 'lib', 'semantic-lane.mjs'),
    );
    await fs.copyFile(path.join(MIRROR_INDEX_DIR, 'lib', 'native.mjs'), path.join(indexDir, 'lib', 'native.mjs'));
    await fs.copyFile(path.join(MIRROR_INDEX_DIR, 'lib', 'impact.mjs'), path.join(indexDir, 'lib', 'impact.mjs'));
    // index-core.mjs statically imports lib/polyglot-imports.mjs (5.1.2 polyglot import graph).
    await fs.copyFile(path.join(MIRROR_INDEX_DIR, 'lib', 'polyglot-imports.mjs'), path.join(indexDir, 'lib', 'polyglot-imports.mjs'));
    await fs.copyFile(path.join(MIRROR_INDEX_DIR, 'lib', 'file-facts.mjs'), path.join(indexDir, 'lib', 'file-facts.mjs'));
    await fs.copyFile(path.join(MIRROR_INDEX_DIR, 'lib', 'kit.mjs'), path.join(indexDir, 'lib', 'kit.mjs'));
    const runtimeDir = path.join(hookRoot, '.claude', 'ukit', 'runtime');
    await fs.mkdir(runtimeDir, { recursive: true });
    for (const file of ['token-utils.mjs', 'async-lock.mjs', 'handoff-intent.mjs']) {
      await fs.copyFile(
        path.join(REPO_ROOT, 'template_project', '.claude', 'ukit', 'runtime', file),
        path.join(runtimeDir, file),
      );
    }
    // "component" scores the `frontend` catalog entry — stage its skill file so
    // existsSkill admits the scored entry and the hook routes.
    await fs.mkdir(path.join(hookRoot, '.claude', 'skills', 'frontend'), { recursive: true });
    await fs.writeFile(
      path.join(hookRoot, '.claude', 'skills', 'frontend', 'SKILL.md'),
      '# frontend\n',
      'utf8',
    );
    // Register the playbook at the project tier so the hook resolution lands on
    // a real file regardless of user/home seeds.
    await writePlaybook(path.join(hookRoot, '.ukit', 'playbooks'), 'small-feature.md',
      `${frontmatter('small-feature', '[local-fix, local-build]')}sf body\n`);

    execFileSync(SKILL_ROUTER_HOOK, [], {
      cwd: hookRoot,
      env: { ...process.env, CLAUDE_PROJECT_DIR: hookRoot, UKIT_HOOK_DEADLINE_MS: '15000', UKIT_HOOK_STAGE_MS: '15000' },
      input: JSON.stringify({ prompt: 'create a search-list component' }),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const state = JSON.parse(
      await fs.readFile(path.join(hookRoot, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(state.routeSummary?.playbookId).toBe('small-feature');
    expect(state.routeSummary?.workGroup).toBe('small-feature');
    expect(state.routeSummary?.path).toBe('direct');
    expect(state.routeSummary?.fastPathKind).toBe('small-feature');

    const audit = JSON.parse(
      await fs.readFile(path.join(hookRoot, '.ukit', 'storage', 'cache', 'route-audit.json'), 'utf8'),
    );
    const entry = (audit.entries ?? [])[0] ?? {};
    expect(entry.playbookId).toBe('small-feature');
    expect(entry.path).toBe('direct');
    expect(entry.fastPathKind).toBe('small-feature');

    // `unnecessary-ceremony` = 0: no task files, no worktree, no INDEX/RUN
    // cursor anywhere under the routed project.
    await expect(
      fs.stat(path.join(hookRoot, 'docs', 'AI_HANDOFF')),
    ).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(fs.stat(path.join(hookRoot, 'docs'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(fs.stat(path.join(hookRoot, '.worktrees'))).rejects.toMatchObject({ code: 'ENOENT' });
    const entries = await fs.readdir(hookRoot);
    expect(entries.filter((name) => /handoff|task/i.test(name))).toEqual([]);
  });

  it('case 2 (contract): small-feature.md ships the DRAFTS §small-feature body verbatim', async () => {
    const raw = await fs.readFile(SMALL_FEATURE_PLAYBOOK, 'utf8');
    const draft = await draftsPlaybookBody('small-feature');
    expect(draft).not.toBeNull();
    expect(raw).toBe(draft);

    expect(raw.startsWith('---\n')).toBe(true);
    expect(raw).toContain('id: small-feature');
    expect(raw).toContain('lanes: [local-fix, local-build]');
    // Five ordered steps + the Reply/Ask-the-human anchors the playbook format
    // contract requires (ARCH §Anti-Bloat ≤~800 words).
    const stepLines = raw.split('\n').filter((line) => /^[1-5]\.\s/.test(line));
    expect(stepLines).toHaveLength(5);
    expect(raw).toContain('Reply:');
    expect(raw).toContain('Ask the human');
    expect(raw.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(800);
  });

  it('case 2 (registry): small-feature registers through loadRegistry', async () => {
    const { loadRegistry } = await import('../../src/index/playbookRegistry.js');
    const records = await loadRegistry({
      projectRoot: path.join(tmpDir, 'no-project'),
      homeDir: path.join(tmpDir, 'no-home'),
      builtinDir: path.join(REPO_ROOT, 'template_user', 'playbooks'),
    });
    const record = records.find((r) => r.playbookId === 'small-feature');
    expect(record).toBeTruthy();
    expect(record.frontmatterValid).toBe(true);
    expect(record.lanes).toEqual(['local-fix', 'local-build']);
    expect(record.workGroup).toBe('small-feature');
  });
});
