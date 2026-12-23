// What a finished process tree cost, on macOS and Linux: `costed(args)` runs node with args and reports CPU time and the largest
// process on stderr in the words of macOS `time -l`; SAMPLER follows a running tree and adds up its memory, processes and disk traffic.
const LINUX = process.platform === 'linux';

/** macOS: proc_pid_rusage. The last quarter second of a short process can be missing. */
const MAC_ROWS = `
import ctypes
lib = ctypes.CDLL('/usr/lib/libproc.dylib')
def table(): return [l.split() for l in subprocess.run(['ps', '-axo', 'pid=,ppid='], capture_output=True, text=True).stdout.splitlines()]
def usage(pid):
    b = ctypes.create_string_buffer(512)
    if lib.proc_pid_rusage(pid, 2, b) != 0: return None
    v = (ctypes.c_uint64 * 18).from_buffer_copy(b.raw[16:160]); return v[8], v[6], v[16], v[17]
`;
/** Linux: /proc. The counters are storage traffic (read_bytes, write_bytes), so data served from the file cache is not in them. */
const LINUX_ROWS = `
import os
page = os.sysconf('SC_PAGE_SIZE')
def stat(pid): return open(f'/proc/{pid}/stat').read().rsplit(')', 1)[1].split()
def table():
    out = []
    for pid in filter(str.isdigit, os.listdir('/proc')):
        try: out.append((pid, stat(pid)[1]))
        except OSError: pass
    return out
def usage(pid):
    try:
        io = dict(l.split(': ') for l in open(f'/proc/{pid}/io').read().splitlines()); s = stat(pid)
        return int(s[19]), int(s[21]) * page, int(io['read_bytes']), int(io['write_bytes'])
    except (OSError, ValueError): return None
`;
export const SAMPLER = `
import json, subprocess, sys, time
${LINUX ? LINUX_ROWS : MAC_ROWS}
top = int(sys.argv[1]); seen = {}; peak_rss = 0; peak_n = 0; samples = 0
while True:
    kids = {}; rows = [(int(p), int(q)) for p, q in table()]
    for pid, ppid in rows: kids.setdefault(ppid, []).append(pid)
    if not any(p == top for p, _ in rows): break
    tree = []; todo = [top]
    while todo:
        x = todo.pop(); tree.append(x); todo += kids.get(x, [])
    rss = 0; alive = 0
    for pid in tree:
        u = usage(pid)
        if u is None: continue
        seen[(pid, u[0])] = (u[2], u[3]); rss += u[1]; alive += 1
    peak_rss = max(peak_rss, rss); peak_n = max(peak_n, alive); samples += 1; time.sleep(0.25)
print(json.dumps({'samples': samples, 'processesSeen': len(seen), 'processesPeak': peak_n, 'treeRssPeakMB': round(peak_rss / 1048576), 'diskReadMB': round(sum(a for a, _ in seen.values()) / 1048576, 1), 'diskWrittenMB': round(sum(b for _, b in seen.values()) / 1048576, 1)}))
`;

// ru_maxrss is in KB on Linux; ru_inblock/ru_oublock count 512-byte blocks that reached the storage.
const LINUX_TIME = `
import resource, subprocess, sys
code = subprocess.call(sys.argv[1:]); r = resource.getrusage(resource.RUSAGE_CHILDREN)
sys.stderr.write(f'\\n {r.ru_utime:.2f} user {r.ru_stime:.2f} sys\\n {r.ru_maxrss * 1024} maximum resident set size\\n {r.ru_inblock} block input operations\\n {r.ru_oublock} block output operations\\n')
sys.exit(code if code >= 0 else 128 - code)
`;
/** Measuring needs macOS or Linux; elsewhere the callers record the wall time alone. */
export const CAN_COST = LINUX || process.platform === 'darwin';
/** [command, args] that runs node with `args` and adds what the finished tree cost to stderr. */
export const costed = (args) => (LINUX ? ['python3', ['-I', '-c', LINUX_TIME, process.execPath, ...args]] : CAN_COST ? ['/usr/bin/time', ['-l', process.execPath, ...args]] : [process.execPath, args]);
