// @test-size integration
// b28 lane C concurrency: REAL overlap via separate OS processes released by a barrier file (never in-process).
// The locked route-state publication, the locked verification-progress merge and the atomic native prebuild
// placement are the existing scope controls that resolve the races. Cases: 2
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { cleanTmp, GUARD_CLI, mkTmp, raceChildren, REPO, ROUTE_TASK_CLI } from './_c-helpers.js';

afterAll(() => { cleanTmp(); });

const HERE = path.dirname(fileURLToPath(import.meta.url));

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

describe('b28 lane C: concurrent access resolved by the existing scope controls', () => {
  it('[V5-03:136] four OS processes route ordinary task prompts for one session at once: every process gets its own classification and guidance and the locked route state stays one committed publication', async () => {
    const root = mkTmp('ukit-b28-route-');
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"b28-route","type":"module"}\n');
    const prompts = [
      'Add pagination to the audit table',
      'Explain how the route cache eviction works',
      'Fix the flaky retry test in the scheduler',
      'Refactor the token counter into a shared helper',
    ];
    const SID = 's1';
    const jobs = prompts.map((prompt) => ({ cli: ROUTE_TASK_CLI, prompt, root, sessionId: SID }));
    const results = await raceChildren(path.join(HERE, "_rt-child.mjs"), jobs);
    // every racer ran the real CLI to completion and got its own classification + applicable guidance back
    for (const [i, r] of results.entries()) {
      expect(r.code, `racer ${i} stderr: ${r.err.slice(0, 400)}`).toBe(0);
      expect(r.out).toContain('summary: task=');
      expect(r.out).toContain('next:');
    }
    // applicable guidance: the actionable prompts each got a routed playbook, the read-only one is not handed a mutation playbook
    expect(results[0].out).toContain('playbook:');
    expect(results[2].out).toContain('playbook:');
    expect(results[1].out).not.toContain('playbook: small-feature');
    // scope control: the shared state is ONE valid committed publication, not interleaved JSON
    const statePath = path.join(root, '.claude', 'ukit', 'skill-router-state.json');
    const state = readJson(statePath);
    expect(state).toBeTypeOf('object');
    expect(state.routePublicationIncomplete ?? false).toBe(false);
    const sidecar = readJson(path.join(root, '.ukit', 'storage', 'cache', 'route-state', `${SID}.json`));
    // the sidecar is the committed confirmation of exactly the published revision
    expect(sidecar.routePersistenceRevision).toBe(state.routePersistenceRevision);
    expect(sidecar.routePublicationIncomplete ?? false).toBe(false);
    expect(sidecar.ts).toBe(state.ts);
    // atomic publication left no torn residues and released the lock
    const residues = fs.readdirSync(path.join(root, '.claude', 'ukit')).filter((n) => n.startsWith('skill-router-state.json.'));
    expect(residues).toEqual([]);
    expect(fs.existsSync(`${statePath}.lock`)).toBe(false);
    // every racer appended its own audit entry keyed by its own request (no cross-racer overwrite)
    const audit = readJson(path.join(root, '.ukit', 'storage', 'cache', 'route-audit.json'));
    const keys = audit.entries.map((e) => e?.requestKey).filter(Boolean);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.length).toBeGreaterThan(0);
  }, 90000);

  it('[V5-16:075] concurrent targeted and dependent verification attempts across OS processes all land in the locked progress state, the routed recommendation stays valid and the broad lane stays governed', async () => {
    const root = mkTmp('ukit-b28-guard-');
    fs.writeFileSync(path.join(root, 'package.json'), '{"name":"b28-guard"}\n');
    const statePath = path.join(root, '.claude', 'ukit', 'skill-router-state.json');
    fs.mkdirSync(path.dirname(statePath), { recursive: true });
    const baseline = {
      fingerprint: 'b28-guard-0',
      ts: Date.now(),
      routeSummary: {
        policyMode: 'auto-run-targeted-then-fallback',
        primaryCommands: ['yarn test tests/a.test.js', 'yarn test tests/b.test.js'],
        fallbackCommands: ['yarn test'],
        preferredOrder: ['yarn test tests/a.test.js', 'yarn test tests/b.test.js', 'yarn test'],
      },
    };
    const baselineBytes = `${JSON.stringify(baseline, null, 2)}\n`;
    fs.writeFileSync(statePath, baselineBytes);
    const commands = ['yarn test tests/a.test.js', 'yarn test tests/b.test.js', 'yarn test tests/c.test.js'];
    const jobs = commands.map((command) => ({ cli: GUARD_CLI, command, root, sessionId: 's1', claudeDir: path.join(REPO, 'template_project', '.claude') }));
    const results = await raceChildren(path.join(HERE, "_guard-child.mjs"), jobs);
    for (const r of results) expect(r.code).toBe(0);
    // locked merge: every concurrent targeted attempt is kept (a stale-snapshot rewrite would drop entries)
    const progress = readJson(path.join(root, '.claude', 'ukit', 'verification-progress.json'));
    for (const c of commands) expect(progress.attemptedCommands).toContain(c);
    expect(progress.fingerprint).toBe('b28-guard-0');
    expect(progress.attemptedCommands).toHaveLength(new Set(progress.attemptedCommands).size); // no duplicates from the race
    // the routed recommendation is untouched by the racing writers: dependent verification stays valid
    expect(fs.readFileSync(statePath, 'utf8')).toBe(baselineBytes);
    expect(fs.existsSync(`${statePath}.lock`)).toBe(false);
    expect(fs.existsSync(path.join(root, '.claude', 'ukit', 'verification-progress.json.lock'))).toBe(false);
    // a follow-up run through the same entry point: the dependent (fallback) lane is allowed now that the targeted lane is recorded
    const after = readJson(path.join(root, '.claude', 'ukit', 'verification-progress.json'));
    expect(after.recentAttempts.some((a) => a.command === 'yarn test tests/a.test.js')).toBe(true);
    const followup = await raceChildren(path.join(HERE, "_guard-child.mjs"), [
      { cli: GUARD_CLI, command: 'yarn test', root, sessionId: 's1', claudeDir: path.join(REPO, 'template_project', '.claude') },
    ]);
    expect(followup[0].body.code).toBe(0);
    expect(followup[0].body.stdout.trim()).toBe(''); // fallback verification allowed, not re-litigated
    // the broad lane stays governed by the routed policy on a fresh routed context: a full-suite
    // run is still asked about before any targeted attempt is recorded
    const fresh = mkTmp('ukit-b28-guard-fresh-');
    fs.writeFileSync(path.join(fresh, 'package.json'), '{"name":"b28-guard"}\n');
    fs.mkdirSync(path.join(fresh, '.claude', 'ukit'), { recursive: true });
    fs.writeFileSync(path.join(fresh, '.claude', 'ukit', 'skill-router-state.json'), `${JSON.stringify(baseline, null, 2)}\n`);
    const broad = spawnSync(process.execPath, [GUARD_CLI], {
      cwd: fresh, encoding: 'utf8', timeout: 30000,
      input: JSON.stringify({ tool_input: { command: 'yarn test' }, session_id: 's1' }),
      env: { ...process.env, PROJECT_ROOT: fresh, CLAUDE_PROJECT_DIR: fresh, UKIT_TEST_CLAUDE_DIR: path.join(REPO, 'template_project', '.claude') },
    });
    expect(broad.stdout).toContain('ADVISORY: Run targeted verification first');
    expect(readJson(path.join(fresh, '.claude', 'ukit', 'skill-router-state.json'))).toEqual(baseline); // advisory only: nothing mutated
  }, 90000);
});
