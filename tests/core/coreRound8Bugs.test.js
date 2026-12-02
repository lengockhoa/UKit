import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import YAML from 'yaml';
import { createDecisionClient } from '../../src/decision/client.js';
import { buildPreflightBatch, validatePreflightAnswers } from '../../src/decision/preflight.js';
import { mergeOmpConfig } from '../../src/core/ompConfigMerge.js';
import { upsertAdvisorBlock } from '../../src/core/codexAdvisor.js';
import { isRecordUsable } from '../../src/core/memory/records.js';

const HOST = {
  fingerprint: 'fp', lanes: ['local-fix'], modelRoles: ['code'], modelIds: { code: 'm' },
  modelEfforts: { code: ['low', 'medium'] }, verificationDepths: ['targeted'],
  canBindModel: true, canBindEffort: true,
};
const ROUTE = {
  routeVersion: 1,
  intent: { kind: 'mutation', mutability: 'mutating' },
  execution: { mode: 'local-fix', rigor: null, riskFloor: 'none', modelTier: 'code', effort: 'medium' },
  capabilityPolicy: { required: ['impact'], recommended: ['related-tests'] },
};
const CONFIG = {
  decisionPlane: {
    portableReasoningEfforts: ['low', 'medium'],
    leaseChoices: [1, 5],
    checkpoints: { default: 'unic-decision/laya-multilingual' },
  },
};
const KEYS = ['execution-lane', 'model-role', 'reasoning-effort', 'rigor', 'capabilities', 'verification-depth', 'lease'];
function answers(over) {
  const base = {
    'execution-lane': 'local-fix', 'model-role': 'code', 'reasoning-effort': 'medium',
    rigor: 1, capabilities: 'required+recommended', 'verification-depth': 'targeted', lease: '5', ...over,
  };
  return KEYS.map((k) => ({
    decisionKey: `preflight.${k}.v1`, kind: 'choice', value: base[k], validationStatus: 'valid', fallbackCode: null,
  }));
}
function validate(over) {
  const { batch, candidateMap } = buildPreflightBatch({ route: ROUTE, hostCapabilities: HOST, config: CONFIG });
  return validatePreflightAnswers(answers(over), {
    hostCapabilities: HOST, riskFloor: { floor: 'none', codes: [] }, candidateMap, batch, config: CONFIG,
  });
}

describe('decision client: non-object question', () => {
  for (const bad of [null, undefined, 5, 'x']) {
    it(`requestBatch returns typed invalid for question ${String(bad)}`, async () => {
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r8-'));
      try {
        const client = createDecisionClient({
          config: { decisionPlane: { enabled: true, stage: 'shadow', timeoutMs: 100, checkpoints: { default: 'a/b' } } },
          transport: async () => { throw new Error('no network'); },
          projectRoot: tmp, homeDir: tmp,
          env: { UKIT_DECISION_BASE_URL: 'https://x.test', UKIT_DECISION_API_KEY: 'k' },
        });
        const out = await client.requestBatch({ questions: [bad], statePacket: {} });
        expect(out.status).toBe('invalid');
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
    });
  }
});

describe('preflight: prototype keys are not capability sets', () => {
  for (const label of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
    it(`rejects capability label ${label}`, () => {
      const r = validate({ capabilities: label });
      expect(r.errors.join(' ')).toContain('unknown capability set');
      expect(r.status).not.toBe('validated');
    });
  }
  it('accepts a real capability label still', () => {
    expect(validate({}).errors).toEqual([]);
  });
});

describe('ompConfigMerge: preserved approval keys are YAML-quoted', () => {
  const rendered = 'tools:\n  approval:\n    read: allow\nother: 1\n';
  for (const key of ['mcp: x', 'a #b', '- dash', '"q"']) {
    it(`keeps parseable YAML for key ${key}`, () => {
      const existing = YAML.stringify({ tools: { approval: { read: 'allow', [key]: 'deny' } }, other: 1 });
      const { text } = mergeOmpConfig(existing, rendered);
      const parsed = YAML.parse(text);
      expect(parsed.tools.approval[key]).toBe('deny');
    });
  }
});

describe('codexAdvisor: mid-file block removal keeps line separation', () => {
  const skill = '/tmp/skill/SKILL.md';
  const block = (eol) => upsertAdvisorBlock('', { skillFile: skill }).trimEnd().replace(/\r?\n/g, eol);
  for (const eol of ['\n', '\r\n']) {
    const tag = eol === '\n' ? 'LF' : 'CRLF';
    it(`does not glue neighbours (${tag})`, () => {
      const text = `line1${eol}${block(eol)}${eol}line2${eol}`;
      expect(upsertAdvisorBlock(text, { remove: true })).toBe(`line1${eol}line2${eol}`);
    });
    it(`keeps blank separator without surplus (${tag})`, () => {
      const text = `line1${eol}${eol}${block(eol)}${eol}line2${eol}`;
      expect(upsertAdvisorBlock(text, { remove: true })).toBe(`line1${eol}${eol}line2${eol}`);
    });
  }
  it('append then remove stays byte-exact', () => {
    const orig = 'a\nb\n';
    const added = upsertAdvisorBlock(orig, { skillFile: skill });
    expect(upsertAdvisorBlock(added, { remove: true })).toBe(orig);
  });
});

describe('records: valid_from window', () => {
  const base = { status: 'active' };
  it('future valid_from is not usable', () => {
    expect(isRecordUsable({ ...base, valid_from: 2000 }, 1000)).toBe(false);
  });
  it('past/null valid_from is usable', () => {
    expect(isRecordUsable({ ...base, valid_from: 500 }, 1000)).toBe(true);
    expect(isRecordUsable({ ...base, valid_from: null }, 1000)).toBe(true);
  });
});
