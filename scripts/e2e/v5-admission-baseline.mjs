#!/usr/bin/env node
// V5-01: records what a published UKit package does with the owner master of tests/trace/b48/l5-admission.js, and the state
// files it leaves behind. `node scripts/e2e/v5-admission-baseline.mjs <package.tgz> <facts.json> <state.json>` (needs npm and git; its own HOME).
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { mkBase, packPrefix } from '../../tests/trace/b48/l5-installed.js';
import { MASTER } from '../../tests/trace/b48/l5-admission.js';
import { digest, driveIntake, driveReview, driveSteering, writeState } from '../../tests/trace/b48/l5-admission-drive.js';
import { redactEvidence } from './registry-consumer.mjs';

const [tgz, facts, state] = process.argv.slice(2);
if (!tgz || !facts || !state) { console.error('usage: v5-admission-baseline.mjs <package.tgz> <facts.json> <state.json>'); process.exit(2); }
const sha = (b) => createHash('sha256').update(b).digest('hex'); const base = mkBase('admission-baseline'); const prefix = packPrefix(base, tgz);
const drive = { intake: driveIntake(base, prefix), steering: driveSteering(base, prefix), review: driveReview(base, prefix, null) };
const head = { package: `@ngockhoale/ukit@${prefix.version}`, tarballSha256: sha(fs.readFileSync(tgz)), masterSha256: sha(MASTER), host: { platform: process.platform, arch: process.arch, node: process.version }, recordedAt: new Date().toISOString(), command: 'node scripts/e2e/v5-admission-baseline.mjs <package.tgz> <facts.json> <state.json>' };
const save = (f, o) => fs.writeFileSync(f, redactEvidence(`${JSON.stringify(o, null, 1)}\n`));
save(facts, { ...head, ms: { intake: drive.intake.ms, review: drive.review.ms }, facts: digest(drive) });
const s = writeState(base, prefix); save(state, { ...head, finding: s.finding, facts: s.facts, files: s.files });
console.log(`recorded ${prefix.version}: ${Object.keys(s.files).length} state files`);
