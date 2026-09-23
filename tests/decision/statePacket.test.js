import { describe, it, expect } from 'vitest';
import {
  buildStatePacket,
  serializeStatePacket,
  estimateTokens,
  assertStateBudget,
  redactStatePacket,
} from '../../src/decision/statePacket.js';

describe('buildStatePacket', () => {
  it('produces a stateVersion:1 packet with whitelisted fields only', () => {
    const packet = buildStatePacket({
      taskClass: 'fix',
      intentSignals: ['tests-failing'],
      execution: { mode: 'direct', rigor: 'r1', phase: 'implement' },
      promptText: 'raw user prompt must never ship',
      apiKey: 'sk-ant-should-not-survive-0000000000',
    });
    expect(packet.stateVersion).toBe(1);
    expect(packet.taskClass).toBe('fix');
    expect(packet.intentSignals).toEqual(['tests-failing']);
    expect(packet.execution).toEqual({ mode: 'direct', rigor: 'r1', phase: 'implement' });
    expect(packet.promptText).toBeUndefined();
    expect(packet.apiKey).toBeUndefined();
  });

  it('serializes deterministically regardless of field insertion order', () => {
    const a = buildStatePacket({ taskClass: 'fix', intentSignals: ['a', 'b'] });
    const b = buildStatePacket({ intentSignals: ['a', 'b'], taskClass: 'fix' });
    expect(serializeStatePacket(a)).toBe(serializeStatePacket(b));
  });
});

describe('estimateTokens / assertStateBudget', () => {
  it('is deterministic and bounded by a conservative byte backstop', () => {
    const text = 'x'.repeat(300);
    expect(estimateTokens(text)).toBe(estimateTokens(text));
    expect(estimateTokens(text)).toBeGreaterThan(0);
  });

  it('accepts a multilingual packet at exactly 1024 tokens', () => {
    // ceil(3072 bytes / 3) = 1024 tokens under the byte backstop.
    const sized = 'x'.repeat(3072);
    expect(estimateTokens(sized)).toBe(1024);
    expect(() => assertStateBudget(sized, 'multilingual')).not.toThrow();
  });

  it('rejects a multilingual packet at 1025 tokens with state-too-large', () => {
    const sized = 'x'.repeat(3073);
    expect(estimateTokens(sized)).toBe(1025);
    expect(() => assertStateBudget(sized, 'multilingual')).toThrowError(/state-too-large/);
  });

  it('enforces the tighter 512-token budget for proven-English state', () => {
    const ok = 'x'.repeat(1536); // 512 tokens
    const over = 'x'.repeat(1537); // 513 tokens
    expect(() => assertStateBudget(ok, 'english')).not.toThrow();
    expect(() => assertStateBudget(over, 'english')).toThrowError(/state-too-large/);
  });

  it('applies the multilingual budget to unknown language class', () => {
    const over = 'x'.repeat(3073);
    expect(() => assertStateBudget(over, 'unknown')).toThrowError(/state-too-large/);
  });

  it('accepts a real packet built from fields', () => {
    const packet = buildStatePacket({
      taskClass: 'fix',
      intentSignals: ['tests-failing'],
      riskSignals: ['touches-auth'],
    });
    expect(() => assertStateBudget(packet, 'multilingual')).not.toThrow();
  });
});

describe('redactStatePacket', () => {
  it('passes a clean packet through with its serialization', () => {
    const packet = buildStatePacket({ taskClass: 'fix' });
    const result = redactStatePacket(packet);
    expect(result.status).toBe('ok');
    expect(JSON.parse(result.serialized).taskClass).toBe('fix');
  });

  it('blocks a packet carrying a secret-shaped value', () => {
    const packet = buildStatePacket({
      taskClass: 'fix',
      summary: 'token is sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    });
    const result = redactStatePacket(packet);
    expect(result.status).toBe('blocked-sensitive');
    // labels only — never the secret value
    expect(JSON.stringify(result)).not.toContain('sk-ant-api03');
  });

  it('honors the sensitive-data gate disable config', () => {
    const packet = buildStatePacket({
      summary: 'token is sk-ant-api03-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    });
    const result = redactStatePacket(packet, {
      config: { security: { sensitiveDataGate: false } },
    });
    expect(result.status).toBe('ok');
  });
});
