import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  appendDecision,
  rotateAppendLogSync,
  sweepExecLedgerDir,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// Field #8: append-only telemetry logs and per-session route-state sidecars grew without bound.
const tmp = () => fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-rotation-'));

describe('field #8 storage rotation', () => {
  it('rotateAppendLogSync renames a log past the cap to .1 and leaves a small log alone', () => {
    const dir = tmp();
    try {
      const log = path.join(dir, 'x.jsonl');
      fs.writeFileSync(log, 'a'.repeat(100));
      expect(rotateAppendLogSync(log, 1000)).toBe(false);
      expect(fs.existsSync(`${log}.1`)).toBe(false);
      fs.writeFileSync(log, 'b'.repeat(1000));
      expect(rotateAppendLogSync(log, 1000)).toBe(true);
      expect(fs.existsSync(log)).toBe(false);
      expect(fs.readFileSync(`${log}.1`, 'utf8')).toBe('b'.repeat(1000));
      // A second rotation replaces the older generation: disk stays ≤ ~2× cap.
      fs.writeFileSync(log, 'c'.repeat(1000));
      expect(rotateAppendLogSync(log, 1000)).toBe(true);
      expect(fs.readFileSync(`${log}.1`, 'utf8')).toBe('c'.repeat(1000));
      expect(rotateAppendLogSync(path.join(dir, 'missing.jsonl'), 1000)).toBe(false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('appendDecision rotates an oversized decisions.tsv and starts a fresh file with its header', async () => {
    const root = tmp();
    try {
      const storage = path.join(root, '.ukit', 'storage');
      fs.mkdirSync(storage, { recursive: true });
      const tsv = path.join(storage, 'decisions.tsv');
      fs.writeFileSync(tsv, 'x'.repeat(4 * 1024 * 1024 + 10));
      const result = await appendDecision(root, { phase: 'p', decision: 'd', why: 'w' });
      expect(result.appended).toBe(true);
      expect(fs.statSync(`${tsv}.1`).size).toBe(4 * 1024 * 1024 + 10);
      const fresh = fs.readFileSync(tsv, 'utf8').split('\n');
      expect(fresh[0]).toBe('ts\tphase\tdecision\twhy\tevidence\tresult');
      expect(fresh[1]).toContain('\tp\td\tw\t');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('route-state sweep evicts only idle (>24h) sidecars past the count cap and keeps live ones', async () => {
    const dir = tmp();
    try {
      const now = Date.now();
      const old = (now - 3 * 24 * 3600 * 1000) / 1000;
      for (let i = 0; i < 6; i += 1) {
        const file = path.join(dir, `old-${i}.json`);
        fs.writeFileSync(file, '{}');
        fs.utimesSync(file, old, old);
      }
      for (let i = 0; i < 3; i += 1) fs.writeFileSync(path.join(dir, `live-${i}.json`), '{}');
      const result = await sweepExecLedgerDir(dir, { maxFiles: 4, random: () => 0 });
      expect(result.removed).toBe(5);
      const left = fs.readdirSync(dir).sort();
      expect(left.filter((n) => n.startsWith('live-'))).toHaveLength(3);
      expect(left).toHaveLength(4);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
