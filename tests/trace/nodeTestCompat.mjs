// node:test-shaped `describe/it/test/before/after…` for the trace suites. Under vitest (the
// project runner) they are built on vitest; under a plain `node --test` they are node:test itself.
// Only `t.name` of the node:test context is used by these suites.
const inVitest = globalThis.__vitest_worker__ !== undefined;
const api = inVitest ? await import('vitest') : await import('node:test');

// Test files register their suites only when a runner is executing them.
export const registering = inVitest || typeof process.env.NODE_TEST_CONTEXT === 'string';

// node:test has no default timeout; vitest does, so pass 0 (none) unless the test sets one.
function register(base) {
  return (title, options, fn) => {
    if (typeof options === 'function') [options, fn] = [{}, options];
    return base(title, { timeout: 0, ...options }, (ctx) => fn({ name: ctx.task.name }));
  };
}

function hook(base) {
  return (fn, options) => base(async () => { await fn(); }, options?.timeout ?? 0);
}

export const it = inVitest ? register(api.it) : api.it;
export const test = inVitest ? register(api.test) : api.test;
export const describe = inVitest
  ? (title, options, fn) => (typeof options === 'function' ? api.describe(title, options) : api.describe(title, options, fn))
  : api.describe;
export const before = inVitest ? hook(api.beforeAll) : api.before;
export const after = inVitest ? hook(api.afterAll) : api.after;
export const beforeEach = inVitest ? hook(api.beforeEach) : api.beforeEach;
export const afterEach = inVitest ? hook(api.afterEach) : api.afterEach;
