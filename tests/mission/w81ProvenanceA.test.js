// @test-size medium
// V5-04 / V5-12 / V5-13 wave 8: distinct provenance per evidence record, explicit requirement and scope references kept
// across a change, dependencies that gate the intended effect, a cold continuation by another authorized session, and
// the canonical producer (job) that diagnostic observations stay linked to.
import { afterEach, describe, it } from 'vitest';
import { cleanRoots, provenance, scopeRefs } from './w81ProvenanceHarness.js';

afterEach(cleanRoots);

describe('distinct source, host or artifact provenance per evidence record', () => {
  // V5-12 #69
  it('lifecycle spans: results from two jobs and worktrees keep separate origins and hosts', async () => { await provenance('lifecycle'); });
  // V5-12 #100
  it('scheduler overlap: results from two jobs and worktrees keep separate origins and hosts', async () => { await provenance('overlap'); });
  // V5-12 #130
  it('scoped verification: results from two jobs and worktrees keep separate origins and hosts', async () => { await provenance('scoped'); });
  // V5-13 #100
  it('caller rewiring: results from two jobs and worktrees keep separate origins and hosts', async () => { await provenance('rewire'); });
  // V5-13 #130
  it('existing suites: results from two jobs and worktrees keep separate origins and hosts', async () => { await provenance('suites'); });
  // V5-13 #191
  it('pack and install: results from two jobs and worktrees keep separate origins and hosts', async () => { await provenance('pack'); });
  // V5-04 #100
  it('ready queue: results from two jobs and worktrees keep separate origins and hosts', async () => { await provenance('ready-queue'); });
  // V5-04 #191
  it('test runner aggregation: results from two jobs and worktrees keep separate origins and hosts', async () => { await provenance('runner'); });
});


describe('explicit requirement and scope references kept while changing', () => {
  // V5-12 #128
  it('normal source edit keeps requirement ids, revision source and job scope', async () => { await scopeRefs('source-edit'); });
  // V5-12 #159
  it('profiled boundary change keeps requirement ids, revision source and job scope', async () => { await scopeRefs('profiled'); });
  // V5-12 #220
  it('release gate change keeps requirement ids, revision source and job scope', async () => { await scopeRefs('gate'); });
  // V5-13 #98
  it('caller rewiring keeps requirement ids, revision source and job scope', async () => { await scopeRefs('rewire'); });
  // V5-13 #128
  it('suite change keeps requirement ids, revision source and job scope', async () => { await scopeRefs('suite'); });
  // V5-13 #189
  it('build and pack change keeps requirement ids, revision source and job scope', async () => { await scopeRefs('pack'); });
  // V5-04 #98
  it('ready queue change keeps requirement ids, revision source and job scope', async () => { await scopeRefs('queue'); });
  // V5-04 #189
  it('test runner change keeps requirement ids, revision source and job scope', async () => { await scopeRefs('runner'); });
});

