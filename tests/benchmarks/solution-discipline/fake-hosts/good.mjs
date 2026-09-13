#!/usr/bin/env node
// Offline fake host: well-formed event stream ending in a terminal event.
// Harmless node script, no network, no real CLI. Used only by driver tests.
const events = [
  { type: 'turn', usage: { input_tokens: 10, output_tokens: 2 } },
  { type: 'turn', usage: { input_tokens: 8, output_tokens: 1 } },
  { type: 'cumulative', usage: { input_tokens: 18, output_tokens: 3 } },
  { type: 'terminal', outcome: 'success' },
];

for (const event of events) {
  process.stdout.write(JSON.stringify(event) + '\n');
}
process.exit(0);
