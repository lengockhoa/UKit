// @test-size medium
// @test-serial compares running times, so it runs alone
// 3.5.5 linearity/ReDoS probes for the runtime polyglot extractor (timing-heavy; see helpers/polyglotLinearity.js).
import * as runtime from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { defineLinearityProbes } from './helpers/polyglotLinearity.js';

defineLinearityProbes('runtime', runtime);
