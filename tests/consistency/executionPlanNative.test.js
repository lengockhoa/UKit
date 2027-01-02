import { describe, it, expect, afterEach } from 'vitest';
import * as native from '../../template_project/.claude/ukit/index/lib/native.mjs';
import { buildExecutionPlan } from '../../template_project/.claude/ukit/index/route-resolver.mjs';

afterEach(() => {
  delete process.env.UKIT_NATIVE;
  delete process.env.UKIT_NATIVE_BIN;
  native.resetNativeBackendCache();
});

describe('ExecutionPlan native capability', () => {
  it('declares js-fallback with the typed reason when native is disabled', () => {
    process.env.UKIT_NATIVE = '0';
    native.resetNativeBackendCache();
    const plan = buildExecutionPlan({ executionMode: 'local-fix', promptText: 'fix the typo' });
    expect(plan.planVersion).toBe(2);
    expect(plan.native).toEqual({ backend: 'js-fallback', reason: 'disabled', ops: [], handshake: false });
  });

  it('declares js-fallback not-installed for a missing override binary', () => {
    process.env.UKIT_NATIVE_BIN = '/nonexistent/ukit-native';
    native.resetNativeBackendCache();
    expect(native.describeNativeCapability()).toMatchObject({ backend: 'js-fallback', reason: 'not-installed', ops: [] });
  });

  it('declares native with all ops (incl. impact) when the backend resolves', () => {
    process.env.UKIT_NATIVE_BIN = process.execPath; // existing file: resolves without spawning
    native.resetNativeBackendCache();
    const plan = buildExecutionPlan({ executionMode: 'local-fix', promptText: 'fix the typo' });
    expect(plan.native).toEqual({ backend: 'native', reason: 'override', ops: ['discover', 'hash', 'grep', 'strip', 'impact', 'schedule', 'select', 'judge', 'execute', 'mentions', 'closure', 'codemode'], handshake: false });
  });

  it('is cached per process: same resolution, no new probing', () => {
    process.env.UKIT_NATIVE = '0';
    native.resetNativeBackendCache();
    expect(native.describeNativeCapability()).toEqual(native.describeNativeCapability());
  });
});
