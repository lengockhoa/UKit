//! The operating system side of `execute`: start one program with everything it
//! starts contained, stop all of it, and read the limits this process lives in.
//!
//! Unix: every program leads a process group of its own. Windows: every program
//! is put into a job object before its first instruction runs; closing the job
//! ends whatever is in it, so the end of this process ends the tests as well.
//! Only std and the few system calls declared below are used.

use std::fs::File;
use std::process::{Child, Command, ExitStatus, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};

use serde_json::{json, Value};

/// How a program ended: an exit code, or on Unix the signal that ended it.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Exit {
    pub code: Option<i64>,
    pub signal: Option<i32>,
}

/// The limits of the enclosing job (Windows): what one run may use of the machine.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Limits {
    pub memory_mb: Option<u64>,
    pub processes: Option<u64>,
    pub cores: Option<f64>,
}
impl Limits {
    pub fn json(&self) -> Value {
        json!({ "memoryMb": self.memory_mb, "processes": self.processes, "cores": self.cores })
    }
}

static SIGNALLED: AtomicBool = AtomicBool::new(false);
/// This process was asked to end (SIGTERM, SIGINT, SIGHUP).
pub fn signalled() -> bool {
    SIGNALLED.load(Ordering::Relaxed)
}

/// Start `cmd` with its output in `log`. The program and all it starts belong to the returned tree.
pub fn start(cmd: &mut Command, log: File) -> std::io::Result<(Child, Tree)> {
    let err = log.try_clone()?;
    cmd.stdin(Stdio::null()).stdout(log).stderr(err);
    sys::start(cmd)
}

pub use sys::{available_memory_mb, enclosing_limits, exit_of, watch_signals, ParentWatch, Tree};

#[cfg(unix)]
mod sys {
    use super::*;
    use std::os::unix::process::{parent_id, CommandExt, ExitStatusExt};

    extern "C" {
        fn kill(pid: i32, signal: i32) -> i32;
        fn signal(signal: i32, handler: extern "C" fn(i32)) -> usize;
    }
    const SIGHUP: i32 = 1;
    const SIGINT: i32 = 2;
    const SIGKILL: i32 = 9;
    const SIGTERM: i32 = 15;
    const ESRCH: i32 = 3;

    pub struct Tree {
        group: i32,
    }
    impl Tree {
        /// Always true: a process group exists as soon as the program does.
        pub fn contained(&self) -> bool {
            true
        }
        pub fn ask_to_end(&self) {
            self.send(SIGTERM);
        }
        pub fn kill(&self) {
            self.send(SIGKILL);
        }
        fn send(&self, signal: i32) {
            if self.group > 1 {
                unsafe { kill(-self.group, signal) }; // SAFETY: group > 1 keeps this off pid 0/1 and off every process; integers only, no memory is shared
            }
        }
        /// True once no member of the group is left.
        pub fn gone(&self) -> bool {
            unsafe { kill(-self.group, 0) != 0 && std::io::Error::last_os_error().raw_os_error() == Some(ESRCH) } // SAFETY: signal 0 delivers nothing, it only asks whether the group exists; errno is read before any other call
        }
    }

    pub fn start(cmd: &mut Command) -> std::io::Result<(Child, Tree)> {
        let child = cmd.process_group(0).spawn()?;
        let group = child.id() as i32;
        Ok((child, Tree { group }))
    }

    pub fn exit_of(status: ExitStatus) -> Exit {
        Exit { code: status.code().map(i64::from), signal: status.signal() }
    }

    extern "C" fn note(_: i32) {
        SIGNALLED.store(true, Ordering::Relaxed);
    }
    pub fn watch_signals() {
        for s in [SIGHUP, SIGINT, SIGTERM] {
            unsafe { signal(s, note) }; // SAFETY: note has the C handler signature and only stores an atomic, which is async-signal-safe
        }
    }

    /// The caller is gone when this process was handed to another parent.
    pub struct ParentWatch(u32);
    impl ParentWatch {
        pub fn new() -> Self {
            ParentWatch(parent_id())
        }
        pub fn lost(&self) -> bool {
            parent_id() != self.0
        }
    }

    /// Unix has no jobs; control groups are read by the caller's machine profile.
    pub fn enclosing_limits() -> Option<Limits> {
        None
    }

    #[cfg(target_os = "macos")]
    pub fn available_memory_mb() -> Option<u64> {
        let out = Command::new("/usr/bin/vm_stat").stdin(Stdio::null()).stderr(Stdio::null()).output().ok()?;
        super::vm_stat_mb(&String::from_utf8_lossy(&out.stdout))
    }
    #[cfg(not(target_os = "macos"))]
    pub fn available_memory_mb() -> Option<u64> {
        let text = std::fs::read_to_string("/proc/meminfo").ok()?;
        let line = text.lines().find_map(|l| l.strip_prefix("MemAvailable:"))?;
        Some(line.split_whitespace().next()?.parse::<u64>().ok()? / 1024)
    }
}

/// Free, inactive, speculative and purgeable pages: what macOS can hand out without swapping.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn vm_stat_mb(text: &str) -> Option<u64> {
    let number = |s: &str| s.chars().skip_while(|c| !c.is_ascii_digit()).take_while(char::is_ascii_digit).collect::<String>().parse::<u64>().ok();
    let page = text.find("page size of ").and_then(|at| number(&text[at..])).unwrap_or(4096);
    let pages: u64 = ["free", "inactive", "speculative", "purgeable"]
        .iter()
        .filter_map(|k| text.lines().find_map(|l| l.strip_prefix(&format!("Pages {k}:"))).and_then(number))
        .sum();
    (pages > 0).then_some(pages * page / 1_048_576)
}

#[cfg(windows)]
mod sys {
    use super::*;
    use std::ffi::c_void;
    use std::mem::{size_of, zeroed};
    use std::os::windows::io::AsRawHandle;
    use std::os::windows::process::CommandExt;
    use std::ptr::null_mut;

    type Handle = *mut c_void;

    #[repr(C)]
    struct BasicLimits {
        process_time: i64,
        job_time: i64,
        flags: u32,
        min_working_set: usize,
        max_working_set: usize,
        active_processes: u32,
        affinity: usize,
        priority: u32,
        scheduling: u32,
    }
    #[repr(C)]
    struct ExtendedLimits {
        basic: BasicLimits,
        io: [u64; 6],
        process_memory: usize,
        job_memory: usize,
        peak_process_memory: usize,
        peak_job_memory: usize,
    }
    #[repr(C)]
    struct Accounting {
        times: [i64; 4],
        page_faults: u32,
        total: u32,
        active: u32,
        terminated: u32,
    }
    #[repr(C)]
    struct CpuRate {
        flags: u32,
        rate: u32,
    }
    #[repr(C)]
    struct ThreadEntry {
        size: u32,
        usage: u32,
        thread: u32,
        owner: u32,
        base_priority: i32,
        delta_priority: i32,
        flags: u32,
    }
    #[repr(C)]
    struct MemoryStatus {
        length: u32,
        load: u32,
        total: u64,
        available: u64,
        rest: [u64; 5],
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateJobObjectW(attributes: *mut c_void, name: *const u16) -> Handle;
        fn SetInformationJobObject(job: Handle, class: i32, info: *const c_void, len: u32) -> i32;
        fn QueryInformationJobObject(job: Handle, class: i32, info: *mut c_void, len: u32, used: *mut u32) -> i32;
        fn AssignProcessToJobObject(job: Handle, process: Handle) -> i32;
        fn TerminateJobObject(job: Handle, code: u32) -> i32;
        fn IsProcessInJob(process: Handle, job: Handle, result: *mut i32) -> i32;
        fn GetCurrentProcess() -> Handle;
        fn CloseHandle(handle: Handle) -> i32;
        fn CreateToolhelp32Snapshot(flags: u32, process: u32) -> Handle;
        fn Thread32First(snapshot: Handle, entry: *mut ThreadEntry) -> i32;
        fn Thread32Next(snapshot: Handle, entry: *mut ThreadEntry) -> i32;
        fn OpenThread(access: u32, inherit: i32, thread: u32) -> Handle;
        fn ResumeThread(thread: Handle) -> u32;
        fn GlobalMemoryStatusEx(status: *mut MemoryStatus) -> i32;
    }
    const BASIC_ACCOUNTING: i32 = 1;
    const EXTENDED_LIMITS: i32 = 9;
    const CPU_RATE: i32 = 15;
    const LIMIT_ACTIVE_PROCESS: u32 = 0x8;
    const LIMIT_AFFINITY: u32 = 0x10;
    const LIMIT_PROCESS_MEMORY: u32 = 0x100;
    const LIMIT_JOB_MEMORY: u32 = 0x200;
    const LIMIT_KILL_ON_CLOSE: u32 = 0x2000;
    const CPU_ENABLED: u32 = 0x1;
    const CPU_HARD_CAP: u32 = 0x4;
    const CPU_MIN_MAX: u32 = 0x10;
    const CREATE_SUSPENDED: u32 = 0x4;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const SNAPSHOT_THREADS: u32 = 0x4;
    const THREAD_SUSPEND_RESUME: u32 = 0x2;

    fn query<T>(job: Handle, class: i32) -> Option<T> {
        unsafe { // SAFETY: only used with the repr(C) integer structs above, for which all-zero is valid; info outlives the call and len is its size
            let mut info: T = zeroed();
            (QueryInformationJobObject(job, class, &mut info as *mut T as *mut c_void, size_of::<T>() as u32, null_mut()) != 0).then_some(info)
        }
    }

    /// A job whose last handle ends everything in it; null when the system refuses one.
    fn new_job() -> Handle {
        unsafe { // SAFETY: both arguments of the create call may be null; limits is a live repr(C) value of the given size; job is closed at most once
            let job = CreateJobObjectW(null_mut(), std::ptr::null());
            if job.is_null() {
                return job;
            }
            let mut limits: ExtendedLimits = zeroed();
            limits.basic.flags = LIMIT_KILL_ON_CLOSE;
            if SetInformationJobObject(job, EXTENDED_LIMITS, &limits as *const _ as *const c_void, size_of::<ExtendedLimits>() as u32) == 0 {
                CloseHandle(job);
                return null_mut();
            }
            job
        }
    }

    /// Without a job (null) the tree is ended by `taskkill /T`, which finds children by their parent.
    pub struct Tree {
        job: Handle,
        pid: u32,
    }
    impl Tree {
        pub fn contained(&self) -> bool {
            !self.job.is_null()
        }
        /// Windows has no request a console program must answer: the tree ends at once.
        pub fn ask_to_end(&self) {
            self.kill();
        }
        pub fn kill(&self) {
            if self.contained() {
                unsafe { TerminateJobObject(self.job, 1) }; // SAFETY: contained() means the job is non-null, and this Tree owns it until drop
            } else {
                let _ = Command::new("taskkill").args(["/pid", &self.pid.to_string(), "/T", "/F"]).creation_flags(CREATE_NO_WINDOW)
                    .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status();
            }
        }
        pub fn gone(&self) -> bool {
            self.contained() && query::<Accounting>(self.job, BASIC_ACCOUNTING).map_or(false, |a| a.active == 0)
        }
    }
    impl Drop for Tree {
        fn drop(&mut self) {
            if self.contained() {
                unsafe { CloseHandle(self.job) }; // SAFETY: the job is non-null and owned by this Tree alone, so it is closed exactly once
            }
        }
    }

    fn resume(pid: u32) -> bool {
        unsafe { // SAFETY: every handle is checked before use and closed once; entry is live and its size field is set as the API demands
            let snapshot = CreateToolhelp32Snapshot(SNAPSHOT_THREADS, 0);
            if snapshot as isize == -1 {
                return false;
            }
            let mut entry: ThreadEntry = zeroed();
            entry.size = size_of::<ThreadEntry>() as u32;
            let mut resumed = false;
            let mut more = Thread32First(snapshot, &mut entry) != 0;
            while more {
                if entry.owner == pid {
                    let thread = OpenThread(THREAD_SUSPEND_RESUME, 0, entry.thread);
                    if !thread.is_null() {
                        resumed |= ResumeThread(thread) != u32::MAX;
                        CloseHandle(thread);
                    }
                }
                more = Thread32Next(snapshot, &mut entry) != 0;
            }
            CloseHandle(snapshot);
            resumed
        }
    }

    pub fn start(cmd: &mut Command) -> std::io::Result<(Child, Tree)> {
        let mut child = cmd.creation_flags(CREATE_SUSPENDED | CREATE_NO_WINDOW).spawn()?;
        let mut tree = Tree { job: new_job(), pid: child.id() };
        if tree.contained() && unsafe { AssignProcessToJobObject(tree.job, child.as_raw_handle() as Handle) } == 0 { // SAFETY: both handles are open: the job is owned by tree, the process handle by child
            unsafe { CloseHandle(tree.job) }; // SAFETY: closed once: job is set to null right after, so drop does not close it again
            tree.job = null_mut(); // an enclosing job may forbid nesting; the run goes on and says so
        }
        if !resume(child.id()) {
            let _ = child.kill();
            let _ = child.wait();
            return Err(std::io::Error::new(std::io::ErrorKind::Other, "the new process could not be resumed"));
        }
        Ok((child, tree))
    }

    pub fn exit_of(status: ExitStatus) -> Exit {
        Exit { code: status.code().map(|c| i64::from(c as u32)), signal: None }
    }
    pub fn watch_signals() {}

    /// The end of the caller closes the request pipe; Windows keeps the parent id of a dead parent.
    pub struct ParentWatch;
    impl ParentWatch {
        pub fn new() -> Self {
            ParentWatch
        }
        pub fn lost(&self) -> bool {
            false
        }
    }

    /// The job this process runs in (a CI agent, a container, a service manager), if any.
    pub fn enclosing_limits() -> Option<Limits> {
        let mut inside = 0;
        if unsafe { IsProcessInJob(GetCurrentProcess(), null_mut(), &mut inside) } == 0 || inside == 0 { // SAFETY: the pseudo handle needs no closing, a null job means any job, and inside outlives the call
            return None;
        }
        let mut out = Limits::default();
        if let Some(x) = query::<ExtendedLimits>(null_mut(), EXTENDED_LIMITS) {
            let on = |flag: u32| x.basic.flags & flag != 0;
            // One process may not exceed its own limit either, and a test worker is one process.
            out.memory_mb = on(LIMIT_JOB_MEMORY).then_some(x.job_memory as u64 >> 20);
            if on(LIMIT_PROCESS_MEMORY) && out.memory_mb.is_none() {
                out.memory_mb = Some(x.process_memory as u64 >> 20);
            }
            if on(LIMIT_ACTIVE_PROCESS) {
                let active = query::<Accounting>(null_mut(), BASIC_ACCOUNTING).map_or(0, |a| a.active);
                out.processes = Some(u64::from(x.basic.active_processes.saturating_sub(active)));
            }
            if on(LIMIT_AFFINITY) {
                out.cores = Some(f64::from(x.basic.affinity.count_ones()));
            }
        }
        if let Some(c) = query::<CpuRate>(null_mut(), CPU_RATE) {
            let share = match c.flags {
                f if f & CPU_ENABLED == 0 => None,
                f if f & CPU_MIN_MAX != 0 => Some(c.rate >> 16),
                f if f & CPU_HARD_CAP != 0 => Some(c.rate),
                _ => None,
            };
            if let Some(share) = share.filter(|s| *s > 0) {
                let all = std::thread::available_parallelism().map_or(1, usize::from) as f64;
                let cores = all * f64::from(share) / 10_000.0;
                out.cores = Some(out.cores.map_or(cores, |c| c.min(cores)));
            }
        }
        Some(out)
    }

    pub fn available_memory_mb() -> Option<u64> {
        unsafe { // SAFETY: m is a live repr(C) integer struct for which all-zero is valid; its length field is set as the API demands
            let mut m: MemoryStatus = zeroed();
            m.length = size_of::<MemoryStatus>() as u32;
            (GlobalMemoryStatusEx(&mut m) != 0).then_some(m.available >> 20)
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        /// The layouts are the ones of winnt.h; a wrong one would be refused by the system or read garbage.
        #[test]
        fn a_job_has_the_limit_it_was_given_and_ends_what_is_in_it() {
            let job = new_job();
            assert!(!job.is_null());
            assert_eq!(query::<ExtendedLimits>(job, EXTENDED_LIMITS).unwrap().basic.flags, LIMIT_KILL_ON_CLOSE);
            unsafe { CloseHandle(job) }; // SAFETY: job came from new_job, is non-null and is not used afterwards
            let mut cmd = Command::new("ping");
            cmd.args(["-n", "60", "127.0.0.1"]).stdout(Stdio::null());
            let (mut child, tree) = start(&mut cmd).unwrap();
            assert!(tree.contained() && !tree.gone());
            drop(tree); // closing the job is all that happens here
            let end = child.wait().unwrap();
            println!("[UVE:691] closing the job ended the process: {end}");
            assert!(!end.success());
        }

        #[test]
        fn the_limits_of_an_enclosing_job_are_read() {
            // This test process joins a job with limits; everything it reads afterwards is what a run inside it would read.
            unsafe { // SAFETY: every struct passed is live, repr(C) and given with its own size; the job stays open for the life of the test process
                let job = CreateJobObjectW(null_mut(), std::ptr::null());
                let mut l: ExtendedLimits = zeroed();
                l.basic.flags = LIMIT_JOB_MEMORY | LIMIT_ACTIVE_PROCESS;
                l.job_memory = 4096 << 20;
                l.basic.active_processes = 40;
                assert_ne!(SetInformationJobObject(job, EXTENDED_LIMITS, &l as *const _ as *const c_void, size_of::<ExtendedLimits>() as u32), 0);
                let rate = CpuRate { flags: CPU_ENABLED | CPU_HARD_CAP, rate: 5_000 };
                let rated = SetInformationJobObject(job, CPU_RATE, &rate as *const _ as *const c_void, size_of::<CpuRate>() as u32) != 0;
                assert_ne!(AssignProcessToJobObject(job, GetCurrentProcess()), 0);
                let got = enclosing_limits().unwrap();
                println!("[UVE:691] read inside the job: memory {:?} MB, processes {:?}, cores {:?}", got.memory_mb, got.processes, got.cores);
                assert_eq!(got.memory_mb, Some(4096));
                assert!(got.processes.unwrap() < 40);
                if rated {
                    let all = std::thread::available_parallelism().map_or(1, usize::from) as f64;
                    assert_eq!(got.cores, Some(all / 2.0));
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn free_memory_counts_the_pages_macos_can_hand_out() {
        let text = "Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free:      64.\nPages active:    1000.\nPages inactive:  128.\nPages speculative: 0.\nPages purgeable: 64.\n";
        assert_eq!(vm_stat_mb(text), Some(4));
        assert_eq!(vm_stat_mb("nothing"), None);
        #[cfg(any(target_os = "macos", target_os = "linux", windows))]
        assert!(available_memory_mb().unwrap() > 0);
    }
}
