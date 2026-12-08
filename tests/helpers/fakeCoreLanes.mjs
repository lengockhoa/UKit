// Shell snippet for a fake `yarn` that emulates the core-lane protocol of scripts/release/run-core-batch.mjs:
// a core lane publishes a queue of <chunks> chunks and writes pass markers for the first <done>; every other
// command echoes the queue dir it was handed (so tests can assert only core lanes receive it).
export function fakeCoreLaneShell(chunks = 1, done = chunks) {
  const queue = JSON.stringify(Array.from({ length: chunks }, (_, i) => ({ files: [`f${i}`] })));
  const markers = Array.from({ length: done }, (_, i) => `: > "$UKIT_CORE_QUEUE_DIR/done-${i}"`).concat(':').join('; ');
  return `case "$*" in *test:release-core-batch*) mkdir -p "$UKIT_CORE_QUEUE_DIR"; printf '%s' '${queue}' > "$UKIT_CORE_QUEUE_DIR/queue.json"; ${markers};; *) echo "QDIR=[$UKIT_CORE_QUEUE_DIR]";; esac`;
}
