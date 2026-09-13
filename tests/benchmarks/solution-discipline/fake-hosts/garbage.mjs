#!/usr/bin/env node
// Offline fake host: one valid event, then a non-JSON line, then a terminal.
// The malformed line must never be silently dropped into a pass.
process.stdout.write(JSON.stringify({ type: 'turn', usage: { input_tokens: 4 } }) + '\n');
process.stdout.write('this is not json\n');
process.stdout.write(JSON.stringify({ type: 'terminal', outcome: 'success' }) + '\n');
process.exit(0);
