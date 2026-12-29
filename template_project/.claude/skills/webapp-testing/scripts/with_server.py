#!/usr/bin/env python3
"""
Start one or more servers, wait for them to be ready, run a command, then clean up.

Usage:
    # Single server
    python scripts/with_server.py --server "npm run dev" --port 5173 -- python automation.py
    python scripts/with_server.py --server "npm start" --port 3000 -- python test.py

    # Multiple servers
    python scripts/with_server.py \
      --server "cd backend && python server.py" --port 3000 \
      --server "cd frontend && npm run dev" --port 5173 \
      -- python test.py
"""

import subprocess
import socket
import time
import sys
import argparse
import os
import signal


def is_server_ready(port, timeout=30):
    """Wait for server to be ready by polling the port."""
    start_time = time.time()
    while time.time() - start_time < timeout:
        try:
            with socket.create_connection(('localhost', port), timeout=1):
                return True
        except (socket.error, ConnectionRefusedError):
            time.sleep(0.5)
    return False


def port_in_use(port):
    try:
        with socket.create_connection(('localhost', port), timeout=1):
            return True
    except OSError:
        return False


def _taskkill_tree(process):
    """Windows: terminate() stops only cmd.exe and leaves the server it started."""
    try:
        subprocess.run(['taskkill', '/PID', str(process.pid), '/T', '/F'], check=True,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
    except (OSError, subprocess.SubprocessError):
        process.kill()  # already gone, or no taskkill


def _terminate_group(process):
    """SIGTERM the whole process group on POSIX; end the whole tree on Windows."""
    if os.name == 'posix':
        try:
            os.killpg(process.pid, signal.SIGTERM)
            return
        except (ProcessLookupError, PermissionError):
            return  # group already gone
    _taskkill_tree(process)


def _kill_group(process):
    """SIGKILL the whole process group on POSIX; end the whole tree on Windows."""
    if os.name == 'posix':
        try:
            os.killpg(process.pid, signal.SIGKILL)
            return
        except (ProcessLookupError, PermissionError):
            return
    _taskkill_tree(process)


def _say(message):
    """print() for cleanup: a closed terminal or pipe must not stop it."""
    try:
        print(message, flush=True)
    except (OSError, ValueError):
        pass


def _exit_on_signal(signum, _frame):
    """Leave through `finally`, so the servers are stopped with this script."""
    signal.signal(signum, signal.SIG_IGN)  # a repeat must not cut cleanup short
    sys.exit(128 + signum)


def main():
    parser = argparse.ArgumentParser(description='Run command with one or more servers')
    parser.add_argument('--server', action='append', dest='servers', required=True, help='Server command (can be repeated)')
    parser.add_argument('--port', action='append', dest='ports', type=int, required=True, help='Port for each server (must match --server count)')
    parser.add_argument('--timeout', type=int, default=30, help='Timeout in seconds per server (default: 30)')
    parser.add_argument('command', nargs=argparse.REMAINDER, help='Command to run after server(s) ready')

    args = parser.parse_args()

    # Remove the '--' separator if present
    if args.command and args.command[0] == '--':
        args.command = args.command[1:]

    if not args.command:
        print("Error: No command specified to run")
        sys.exit(1)

    # Parse server configurations
    if len(args.servers) != len(args.ports):
        print("Error: Number of --server and --port arguments must match")
        sys.exit(1)

    servers = []
    for cmd, port in zip(args.servers, args.ports):
        servers.append({'cmd': cmd, 'port': port})

    # A server left over on a port would pass the readiness check in place of
    # the new one. Checked before anything starts: one server may open several.
    busy = [str(port) for port in args.ports if port_in_use(port)]
    if busy:
        print(f"Error: port {', '.join(busy)} is already in use. Stop that process, "
              "or run the command directly if it is the server you want to test.")
        sys.exit(1)

    server_processes = []

    # The servers run in their own sessions: a kill of this script (tool timeout,
    # closed terminal) does not reach them.
    for name in ('SIGTERM', 'SIGHUP'):
        signum = getattr(signal, name, None)
        if signum is not None and signal.getsignal(signum) != signal.SIG_IGN:
            signal.signal(signum, _exit_on_signal)

    try:
        # Start all servers
        for i, server in enumerate(servers):
            print(f"Starting server {i+1}/{len(servers)}: {server['cmd']}")

            # Use shell=True to support commands with cd and &&.
            # C80-17: stdout/stderr go to the inherited terminal, NOT PIPE —
            # a piped-but-undrained server deadlocks once it logs past the OS
            # pipe buffer (~64KB) and is_server_ready then reports a bogus
            # "failed to start" timeout.
            # C80-18: start_new_session puts the shell + all its children in a
            # dedicated process group so cleanup can signal the WHOLE tree —
            # terminate() alone kills only the /bin/sh wrapper and orphans the
            # real server (port stays bound for the next run).
            process = subprocess.Popen(
                server['cmd'],
                shell=True,
                start_new_session=(os.name == 'posix'),
            )
            server_processes.append(process)

            # Wait for this server to be ready
            print(f"Waiting for server on port {server['port']}...")
            if not is_server_ready(server['port'], timeout=args.timeout):
                raise RuntimeError(f"Server failed to start on port {server['port']} within {args.timeout}s")

            print(f"Server ready on port {server['port']}")

        print(f"\nAll {len(servers)} server(s) ready")

        # Run the command
        print(f"Running: {' '.join(args.command)}\n")
        result = subprocess.run(args.command)
        sys.exit(result.returncode)

    finally:
        # A further signal does not cut the cleanup short, it ends the waiting.
        def _kill_rest(_signum, _frame):
            for process in server_processes:
                if process.returncode is None:
                    _kill_group(process)

        for name in ('SIGINT', 'SIGTERM', 'SIGHUP'):
            if hasattr(signal, name):
                signal.signal(getattr(signal, name), _kill_rest)

        # Clean up all servers
        _say(f"\nStopping {len(server_processes)} server(s)...")
        for process in server_processes:
            _terminate_group(process)
        deadline = time.monotonic() + 5  # one grace period for all of them
        for i, process in enumerate(server_processes):
            try:
                process.wait(timeout=max(0, deadline - time.monotonic()))
            except subprocess.TimeoutExpired:
                _kill_group(process)
                process.wait()
            _say(f"Server {i+1} stopped")
        _say("All servers stopped")


if __name__ == '__main__':
    main()
