// The release phases run side by side, so a failing run may name any phase that needs no other one first.
// This returns the phase a run names as failed and the ones that may be first, from the shipped step list and plan.
import { releaseSteps } from '../../scripts/release/release-steps.mjs';

const LATE = /^(Core test suite|Local package dry-run)/;
export const EARLY_STEPS = releaseSteps.map((s) => s.label).filter((l) => !LATE.test(l));
export const failedStep = (text) => /FAILED at step: (.*?)(?:; not run: \d+ phase\(s\))?$/m.exec(text)?.[1] ?? null;
