import { triageBug as shippedTriageBug } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

/** `ukit index triage` and `yarn bug:triage`: the triage the agents run, with the usage line of this command. */
export async function triageBug({ rootDir = process.cwd(), signature } = {}) {
  if (!signature || !signature.trim()) {
    throw new Error('Bug signature is required. Usage: yarn bug:triage -- "<error signature>"');
  }
  return shippedTriageBug({ rootDir, signature });
}
