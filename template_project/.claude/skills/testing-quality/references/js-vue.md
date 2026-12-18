# JS / Vue test rules (vitest, jest, @vue/test-utils)

Plain-markdown reference for the `testing-quality` Hard Rules. Applies to Vue 2/3, Nuxt, Vue CLI, Node libraries.

## Setup
- Use the runner the project already has (`package.json` devDependencies). Vue CLI (webpack/babel) projects: `@vue/cli-plugin-unit-jest`; adding `vitest` is an owner decision. Nuxt: `@nuxt/test-utils` with `vitest`; composables/utils need no Nuxt runtime.
- Environment per file: `// @vitest-environment node` for pure logic (fastest); `jsdom`/`happy-dom` only for components. Never default the whole suite to a DOM.

## Components (@vue/test-utils)
- MUST test behaviour through props in, emitted events / rendered text out. NEVER assert on `wrapper.vm` private state or CSS class detail unless it is the contract.
- `mount` by default (real children, so integration bugs show). Stub only problem children (network, heavy deps, third-party widgets) with `global.stubs`; `shallowMount` only for a documented reason. Query by role/label/text (`getByRole`/`findByRole` from Testing Library, or `find('[aria-label=...]')`), not CSS class or `wrapper.vm`. Set up Pinia/router with real test instances (`createTestingPinia({ stubActions: true })`, `createRouter({ history: createMemoryHistory() })` passed in `global.plugins`).
- `await wrapper.trigger(...)` / `await flushPromises()` / `await nextTick()`; never `setTimeout` waits. Unmount in `afterEach` (`enableAutoUnmount(afterEach)`).
- One shared `factory(overrides)` per file building props/global options.
- Snapshots: small and reviewed, never whole pages; prefer explicit assertions.

## Network and I/O
- No real network. `msw` (`setupServer`, `onUnhandledRequest: 'error'`): start in `beforeAll`, `resetHandlers` in `afterEach`, `close` in `afterAll`; or `vi.stubGlobal('fetch', vi.fn(...))` with `vi.unstubAllGlobals()` in `afterEach` (jest: `jest.spyOn(global, 'fetch')` + restore); axios: `axios-mock-adapter` or mock the API module.
- Mock modules at the boundary (`vi.mock('@/api/client')`) and return complete response shapes.
- File system: `fs.mkdtempSync(os.tmpdir())` per file, removed in `afterAll`; never write into the repo.
- Repo paths: resolve from the test file (`path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')`), never `path.resolve('rel')` / `process.cwd()`; the release gate and CI run from other cwds. Spawned scripts and `git` calls get an explicit `cwd`.

## Time, randomness, env
- `vi.useFakeTimers()` / `jest.useFakeTimers()` in the test, `useRealTimers()` in `afterEach`; `vi.setSystemTime(new Date('2024-01-01'))` for dates; debounce/throttle/animation via `advanceTimersByTime`.
- `vi.spyOn(Math, 'random').mockReturnValue(0.5)` or inject the value.
- Env: `vi.stubEnv('X','1')` + `vi.unstubAllEnvs()` in `afterEach`; never assign `process.env.X` bare. Set `TZ=UTC` in the runner config.

## Speed
- vitest: `--reporter=json --outputFile=report.json` to measure; `isolate: false` only when files do not mutate globals; `test.concurrent` only for fully independent async cases. Converting `execFileSync` to async `execFile`/`spawn` for concurrency: add `child.stdin.on('error', () => {})` before writing stdin — a child that exits without reading stdin raises an uncaught EPIPE that fails the run even when every test passed. `describe.concurrent` only helps wait-bound cases (child processes, I/O); CPU-bound in-thread work (folds, parsers, randomized loops) shares one worker thread, so concurrency only stacks every case onto the per-test timeout under release-gate load — keep such cases sequential. Concurrent real spawns of a hook with a self-deadline (skill-router: 3000 ms, `UKIT_HOOK_DEADLINE_MS`) can overrun it under gate load and exit 0 with partial state; a test that asserts semantics, not latency, must pass `UKIT_HOOK_DEADLINE_MS: '15000'` plus an execFile `timeout`.
- jest: `--json --outputFile=report.json`, `--maxWorkers=50%`, `--shard` in CI, `@swc/jest` instead of babel-jest where config allows, `--detectOpenHandles` for leaks.
- Heavy module graph imported by every file: mock it or import the leaf module, not the barrel `index.js`.

## Flaky causes to check first
Unawaited promises, real timers, teardown `rm` of a dir a just-closed child/supervisor still writes into (ENOTEMPTY — use `fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })`), shared module state (`vi.resetModules()` / `vi.restoreAllMocks()` in `afterEach`), test order, DOM left mounted, timezone/locale, random data.
