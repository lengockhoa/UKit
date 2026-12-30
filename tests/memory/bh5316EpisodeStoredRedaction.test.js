// A memory episode is a stored copy of the owner's prompt and last verification command. It used
// to get only the guard patterns, so a password in a URL, an `X_TOKEN=` value or an npm token was
// kept verbatim in .ukit/storage/memory. It now also gets the stored-copy shapes the hooks use.
import { describe, expect, it } from 'vitest';
import { buildEpisode } from '../../src/core/memory/episodes.js';

// Synthetic values, assembled at runtime: no secret-shaped literal in the source.
const PW = ['Qz7w', 'Plain', 'Pw9x'].join('');
const VAR = ['Vx93', 'kLmQ', '2rTt8pZw'].join('');
const NPM = ['npm', '_', 'Ab12Cd34Ef56'.repeat(3)].join('');

const ledger = (taskPrompt, command) => ({
  taskPrompt,
  writeSucceeded: true,
  receipts: [
    { kind: 'write', success: true, file: 'deploy.js' },
    ...(command ? [{ kind: 'verification', success: true, command }] : []),
  ],
  verificationAttempted: Boolean(command),
  verificationSucceeded: Boolean(command),
});

describe('episode text uses stored-copy redaction', () => {
  it('masks a URL password, a secret variable and an npm token in the task prompt', () => {
    const built = buildEpisode(ledger(`connect postgres://admin:${PW}@db/app, set DEPLOY_TOKEN=${VAR}, publish ${NPM}`), { projectRoot: '/p' });
    for (const raw of [PW, VAR, NPM]) expect(built.text).not.toContain(raw);
    expect(built.text).toContain('[REDACTED:password in URL]');
    expect(built.text).toContain('DEPLOY_TOKEN=[REDACTED:secret variable]');
  });

  it('masks a password option in the stored verification command', () => {
    const built = buildEpisode(ledger('run the checks', `node check.js --password ${PW}1!`), { projectRoot: '/p' });
    expect(built.command).not.toContain(PW);
    expect(built.text).not.toContain(PW);
  });

  it('keeps plain prompts unchanged and stays a passthrough with the gate off', () => {
    expect(buildEpisode(ledger('rename the deploy helper'), { projectRoot: '/p' }).text).toContain('rename the deploy helper');
    const off = buildEpisode(ledger(`set DEPLOY_TOKEN=${VAR}`), { projectRoot: '/p', config: { security: { sensitiveDataGate: false } } });
    expect(off.text).toContain(VAR);
  });
});
