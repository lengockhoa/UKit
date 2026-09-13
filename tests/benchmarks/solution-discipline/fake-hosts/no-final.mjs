#!/usr/bin/env node
// Offline fake host: reports usage but exits without a terminal event.
// Missing terminal -> incomplete, never success.
process.stdout.write(JSON.stringify({ type: 'turn', usage: { input_tokens: 3, output_tokens: 2 } }) + '\n');
process.exit(0);
