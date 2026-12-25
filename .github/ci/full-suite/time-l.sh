#!/bin/bash
# Installed as /usr/bin/time on the Linux runners: the tests that measure peak memory ask for the macOS form (`-l`, bytes).
# GNU time does the measuring; only the layout and the unit of its answer change. Any other option goes to GNU time as it is.
[ "$1" = "-l" ] || exec /usr/bin/time.gnu "$@"
shift
out=$(mktemp)
/usr/bin/time.gnu -q -o "$out" -f '%e %U %S %M' "$@"
code=$?
awk '{ printf "%17.2f real %12.2f user %12.2f sys\n%20d  maximum resident set size\n", $1, $2, $3, $4 * 1024 }' "$out" >&2
rm -f "$out"
exit $code
