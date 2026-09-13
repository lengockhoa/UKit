#!/usr/bin/env node
// Offline fake host: emits partial output then hangs past any test deadline.
// Harmless node script; the driver is expected to kill and reap it.
process.stdout.write('HANG_MARKER: partial output before timeout\n');
setInterval(() => {}, 1000); // never terminates on its own
