#!/usr/bin/env node
// Offline fake host: writes one event then exits nonzero.
// Harmless node script, no network, no real CLI.
process.stdout.write(JSON.stringify({ type: 'terminal', outcome: 'success' }) + '\n');
process.stderr.write('FAKE_FAIL_MARKER: simulated infrastructure failure\n');
process.exit(3);
