import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadCorpus } from '../../../scripts/audit/subagent-cost/reader.mjs';
import { buildTree } from '../../fixtures/subagent-cost/buildTree.js';

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'subagent-reader-'));

describe('loadCorpus', () => {
  it('attributes calls on a synthetic tree to prompt turns and agents', async () => {
    const root = temp();
    try {
      buildTree(root);
      const corpus = await loadCorpus(root);
      expect(corpus.turns).toHaveLength(2);
      expect(corpus.agents).toHaveLength(3);
      expect(corpus.calls).toHaveLength(6);
      expect(corpus.calls.reduce((sum, call) => sum + call.input, 0)).toBe(66);
      expect(corpus.calls.map(({ id, depth }) => ({ id, depth }))).toEqual([
        { id: 'parent-message-1', depth: 0 },
        { id: 'main-after-1', depth: 0 },
        { id: 'parent-message-2', depth: 0 },
        { id: 'sub-agent-plan', depth: 1 },
        { id: 'sub-agent-review', depth: 1 },
        { id: 'sub-agent-plan-2', depth: 1 },
      ]);
      for (const call of corpus.calls) {
        expect(call).toHaveProperty('depth');
        expect(call).not.toHaveProperty('_depth');
        expect(call).not.toHaveProperty('_dedupeKey');
      }
      expect(corpus.agents.map(({ agentType, turnId, depth }) => ({ agentType, turnId, depth }))).toEqual([
        { agentType: 'planner', turnId: `${path.basename(root)}#1`, depth: 1 },
        { agentType: 'reviewer', turnId: `${path.basename(root)}#1`, depth: 1 },
        { agentType: 'planner', turnId: `${path.basename(root)}#2`, depth: 1 },
      ]);
      expect(corpus.stats.files).toBe(4);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('deduplicates message ids with the last usage and counts duplicates', async () => {
    const root = temp();
    try {
      buildTree(root, { duplicate: true });
      const corpus = await loadCorpus(root);
      expect(corpus.calls).toHaveLength(1);
      expect(corpus.calls[0].input).toBe(9);
      expect(corpus.stats.dupIds).toBe(1);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('keeps and flags a call whose usage is all zero', async () => {
    const root = temp();
    try {
      buildTree(root, { zero: true });
      const corpus = await loadCorpus(root);
      expect(corpus.calls).toHaveLength(1);
      expect(corpus.calls[0].zero).toBe(true);
      expect(corpus.stats.zeroUsage).toBe(1);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('skips malformed JSON and retains agents without metadata', async () => {
    const root = temp();
    try {
      buildTree(root, { malformed: true, missingMeta: true });
      const corpus = await loadCorpus(root);
      expect(corpus.stats.malformed).toBe(1);
      expect(corpus.stats.missingMeta).toBe(1);
      expect(corpus.agents[0]).toMatchObject({ hasMeta: false, agentType: 'unknown' });
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('preserves nested spawn depth and marks unmatched parent links unattributed', async () => {
    const root = temp();
    try {
      buildTree(root, { nestedOrphan: true });
      const corpus = await loadCorpus(root);
      expect(corpus.agents[0]).toMatchObject({ depth: 2, parentAgentId: 'parent-agent', turnId: `${path.basename(root)}#1` });
      expect(corpus.agents[1].turnId).toBe(`${path.basename(root)}#unattributed`);
      expect(corpus.stats.noParent).toBe(1);
      expect(corpus.stats.unattributed).toBe(1);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('throws for a missing root and filters all calls beyond since', async () => {
    const missing = path.join(os.tmpdir(), `absent-${process.pid}-${Date.now()}`);
    await expect(loadCorpus(missing)).rejects.toThrow(`root not found: ${missing}`);
    const root = temp();
    try {
      buildTree(root, { zero: true });
      const corpus = await loadCorpus(root, { since: '2999-01-01T00:00:00.000Z' });
      expect(corpus.calls).toEqual([]);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});
