"""Run frozen pilot tests with an explicit import root under python -I.

Usage: python -I run-acceptance.py ARM_ROOT [fixtures/a]
The harness invokes this outside the extracted archive, never from its cwd.
"""
import pathlib
import sys

import pytest

root = pathlib.Path(sys.argv[1]).resolve()
target = (root / (sys.argv[2] if len(sys.argv) > 2 else "fixtures")).resolve()
if not target.is_relative_to(root):
    raise SystemExit("acceptance target must be inside arm root")
sys.path.insert(0, str(root))
raise SystemExit(pytest.main([str(target), "-q", "--import-mode=importlib", "-p", "no:cacheprovider"]))
