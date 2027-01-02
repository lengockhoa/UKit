// Pins the measured host load for Code Mode tests (policy host-overloaded gate); the gate itself is tested with an explicit loadavg.
process.env.UKIT_CODEMODE_LOADAVG ??= '0';
