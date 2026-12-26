// @test-size medium
// @test-serial compares running times, so it runs alone
// 3.5.5 linearity/ReDoS probes for the src polyglot extractor (timing-heavy; see helpers/polyglotLinearity.js).
import { extractSymbols } from '../../src/index/buildIndex.js';
import { defineLinearityProbes } from './helpers/polyglotLinearity.js';

defineLinearityProbes('src', { extractSymbols });
