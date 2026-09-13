#!/usr/bin/env node
// Offline fake host: per-turn deltas followed by a final cumulative summary.
// Correct accounting counts the cumulative summary once, never deltas + summary.
process.stdout.write(JSON.stringify({ type: 'turn', usage: { input_tokens: 10, output_tokens: 2 } }) + '\n');
process.stdout.write(JSON.stringify({ type: 'turn', usage: { input_tokens: 8, output_tokens: 1 } }) + '\n');
process.stdout.write(
  JSON.stringify({ type: 'cumulative', usage: { input_tokens: 18, output_tokens: 3 } }) + '\n',
);
process.stdout.write(JSON.stringify({ type: 'terminal', outcome: 'success' }) + '\n');
process.exit(0);
