import { describe, expect, it } from 'vitest';
import { classifyTask, detectComplexity, selectModel } from '../../src/core/router/router.js';
import { shouldEscalate } from '../../src/core/router/advisor.js';

describe('router', () => {
  it('routes simple chat to the fast tier', () => {
    const classification = classifyTask('JWT là gì? Giải thích ngắn gọn giúp tôi.');

    expect(classification.type).toBe('simple_chat');
    expect(classification.complexity).toBe('low');
    expect(classification.recommendedTier).toBe('fast');
  });

  it('routes straightforward coding work to the balanced tier', () => {
    const classification = classifyTask('Rename field `userName` to `displayName` in src/user.ts.');

    expect(classification.type).toBe('coding');
    expect(classification.complexity).toBe('low');
    expect(classification.recommendedTier).toBe('balanced');
  });

  it('routes architecture and security work to the powerful tier', () => {
    const classification = classifyTask(
      'Design the authentication architecture, compare trade-offs, and review the security risks across 7 modules.',
    );

    expect(classification.type).toBe('reasoning');
    expect(classification.complexity).toBe('high');
    expect(classification.recommendedTier).toBe('powerful');
  });

  it('treats repeated hard debugging as high-complexity work', () => {
    const classification = classifyTask(
      'Debug this crash after 3 failed attempts. Stack trace still points to the router retry loop.',
      'Previous attempts failed twice and the same error keeps happening in 6 files.',
    );

    expect(detectComplexity(
      'Debug this crash after 3 failed attempts. Stack trace still points to the router retry loop.',
      'Previous attempts failed twice and the same error keeps happening in 6 files.',
    )).toBe('high');
    expect(classification.type).toBe('debug_hard');
    expect(classification.recommendedTier).toBe('powerful');
  });

  it('does not route substring keyword false positives', () => {
    expect(classifyTask('transform information').type).toBe('simple_chat');
    expect(classifyTask('classify this task').type).toBe('simple_chat');
    expect(classifyTask('can you help me profile this?').type).toBe('simple_chat');
    expect(classifyTask('read config.json').type).toBe('simple_chat');
  });

  it('still routes explicit review and coding keywords', () => {
    expect(classifyTask('review this code').type).toBe('review');
    expect(classifyTask('please update src/core/fileOps.js').type).toBe('coding');
  });

  it('maps the selected tier to the configured model name', () => {
    const model = selectModel(
      { recommendedTier: 'balanced' },
      {
        fast: 'haiku',
        balanced: 'sonnet',
        powerful: 'opus',
      },
    );

    expect(model).toBe('sonnet');
  });

  it('escalates to advisor after repeated failures or explicit request', () => {
    expect(shouldEscalate({ type: 'retry_exceeded', attempts: 2 })).toBe(true);
    expect(shouldEscalate({ type: 'user_requested', attempts: 0 })).toBe(true);
    expect(shouldEscalate({ type: 'retry_exceeded', attempts: 1 })).toBe(false);
  });
});
