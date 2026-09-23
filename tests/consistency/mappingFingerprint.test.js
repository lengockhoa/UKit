import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AGENT_TIER_BINDINGS,
  CLAUDE_AGENT_PROVIDER_HINTS,
  COST_TIER_ORDER,
  ESCALATION_CAP,
  OMP_MODEL_ROLES,
  OMP_TIER_ROLES,
  VISION_CAPABILITY_TIER,
} from '../fixtures/mappingFingerprint.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);

function readFrontmatterModel(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  const match = text.match(/^model:\s*(.+)$/m);
  return match ? match[1].trim() : null;
}

// WS-F: these tests lock the tier-role behavior map — which agent binds which tier, which
// unic-* label each harness role resolves to, and the tier structure in config. They must
// keep passing when provider identities change, and fail loudly when the ROLE mapping drifts
// (e.g. an agent silently rebound from code to lite), because that changes UKit's routing
// behavior for every installed project.
describe('claude agent definitions bind the fingerprinted tier roles', () => {
  for (const [agent, tier] of Object.entries(AGENT_TIER_BINDINGS)) {
    it(`${agent} binds the ${tier} role`, () => {
      const filePath = abs(`template_project/.claude/agents/${agent}.md`);
      expect(fs.existsSync(filePath)).toBe(true);
      const modelLine = readFrontmatterModel(filePath);
      expect(modelLine).toBeTruthy();
      expect(CLAUDE_AGENT_PROVIDER_HINTS[agent]).toBeTruthy();
      if (tier === 'vision') {
        // Vision's model IS the stable label — it must never be a provider alias.
        expect(modelLine.startsWith('unic-vision')).toBe(true);
      } else {
        expect(modelLine).toMatch(
          new RegExp(`^${CLAUDE_AGENT_PROVIDER_HINTS[agent]}\\s+#\\s*unic-${tier}\\b`)
        );
      }
    });
  }

  it('defines a binding for every shipped template agent', () => {
    const shipped = fs.readdirSync(abs('template_project/.claude/agents'))
      .filter((f) => f.endsWith('.md'))
      .map((f) => f.replace(/\.md$/, ''));
    expect(shipped.sort()).toEqual(Object.keys(AGENT_TIER_BINDINGS).sort());
  });
});

describe('omp agent definitions bind the fingerprinted tier roles', () => {
  for (const [agent, tier] of Object.entries(AGENT_TIER_BINDINGS)) {
    it(`${agent} binds @${tier}`, () => {
      const filePath = abs(`template_project/.omp/agents/${agent}.md`);
      expect(fs.existsSync(filePath)).toBe(true);
      expect(readFrontmatterModel(filePath).startsWith(`"@${OMP_TIER_ROLES[tier]}"`)).toBe(true);
    });
  }
});

describe('omp modelRoles resolve to the stable unic-* labels', () => {
  const configText = fs.readFileSync(abs('template_project/.omp/config.yml'), 'utf8');

  it('maps every role to its unic-* label', () => {
    for (const [role, label] of Object.entries(OMP_MODEL_ROLES)) {
      expect(configText).toMatch(new RegExp(`^\\s*${role}:\\s*${label}\\s*$`, 'm'));
    }
  });
});

describe('config modelTiers keep the stable tier structure', () => {
  const config = JSON.parse(fs.readFileSync(abs('template_project/ukit/storage/config.json'), 'utf8'));
  const modelTiers = config?.orchestration?.modelTiers ?? {};
  const escalation = config?.orchestration?.escalation ?? {};

  it('has exactly the lite/code/smart/vision tiers', () => {
    expect(Object.keys(modelTiers).sort()).toEqual([...COST_TIER_ORDER, 'vision'].sort());
  });

  it('maps every cost tier to its stable unic-* generic label', () => {
    for (const tier of COST_TIER_ORDER) {
      expect(modelTiers[tier].genericModel).toBe(OMP_MODEL_ROLES[tier]);
    }
  });

  it('maps vision to unic-vision and marks it a capability tier', () => {
    expect(modelTiers.vision.genericModel).toBe(OMP_MODEL_ROLES.vision);
    expect(modelTiers.vision.capabilityTier).toBe(VISION_CAPABILITY_TIER);
  });

  it('keeps provider identities unpinned (claudeModel may change freely)', () => {
    for (const tier of [...COST_TIER_ORDER, 'vision']) {
      expect(typeof modelTiers[tier].claudeModel).toBe('string');
      expect(modelTiers[tier].claudeModel.trim().length).toBeGreaterThan(0);
    }
  });

  it('keeps vision out of the escalation cost ladder', () => {
    expect(escalation.tierOrder).toEqual(COST_TIER_ORDER);
    expect(escalation.cap).toBe(ESCALATION_CAP);
    expect(escalation.tierOrder).not.toContain('vision');
  });
});
