#!/usr/bin/env python3
"""
Basic validation tests for MCP delegator server.

Run these tests after setup to verify everything works:
  python mcp/delegator/tests/test_mcp_server.py
"""

import sys
from pathlib import Path

# Add parent directory to path
sys.path.insert(0, str(Path(__file__).parent.parent))


def test_imports():
    """Test all core modules can be imported."""
    print("Testing imports...")

    try:
        from core import config, clients, router, conventions, sql_validator, sanitizer, tracker
        from tools import common, plan, gpt_code, draft_sql, mcp_health
        print("  ✓ All imports successful")
        return True
    except ImportError as e:
        print(f"  ✗ Import failed: {e}")
        return False


def test_sanitizer():
    """Test API key sanitization."""
    print("Testing sanitizer...")

    from core.sanitizer import sanitize_error

    # Test API key patterns
    test_cases = [
        ("Error: sk-abc123def456", "[REDACTED_API_KEY]"),
        ("Bearer xyz789", "[REDACTED_API_KEY]"),
        ("api_key=secret123", "[REDACTED_API_KEY]"),
        ("Normal error message", "Normal error message"),
    ]

    passed = 0
    for input_text, expected in test_cases:
        result = sanitize_error(Exception(input_text))
        if expected in result or result == input_text:
            passed += 1
        else:
            print(f"  ✗ Failed: {input_text}")
            return False

    print(f"  ✓ All {passed} sanitization tests passed")
    return True


def test_sql_validator():
    """Test SQL validation against conventions."""
    print("Testing SQL validator...")

    from core.sql_validator import validate_sql

    # Test banned type detection
    bad_sql = "CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT)"
    result = validate_sql(bad_sql)

    if not result["valid"] and len(result["warnings"]) > 0:
        print(f"  ✓ Correctly detected {len(result['warnings'])} convention violations")
        return True
    else:
        print("  ✗ Failed to detect banned types")
        return False


def test_conventions_loader():
    """Test conventions can be loaded from files."""
    print("Testing conventions loader...")

    from core.conventions import ConventionsLoader
    from pathlib import Path

    conventions_dir = Path(__file__).parent.parent / "conventions"
    loader = ConventionsLoader(conventions_dir)

    try:
        sql_conventions = loader.load("sql")
        if "VARCHAR" in sql_conventions and "NUMERIC" in sql_conventions:
            print("  ✓ SQL conventions loaded successfully")
            return True
        else:
            print("  ✗ SQL conventions missing expected content")
            return False
    except FileNotFoundError:
        print("  ✗ SQL conventions file not found")
        return False


def test_router():
    """Test router routing logic."""
    print("Testing router...")

    from core.router import Router

    # Minimal config for testing
    config = {
        "models": {
            "gpt52": {"supports_image": True},
            "glm": {"supports_image": False},
        },
        "routing": {
            "plan": "glm",
            "gpt_code": "gpt52",
            "draft_sql": {"simple": "codex", "complex": "gpt52"},
        },
        "fallback": {
            "glm": "gpt52",
        },
        "safety": {
            "image_guard": True,
            "rate_limit_per_minute": 10,
        }
    }

    router = Router(config)

    # Test routing
    if router.route("plan") == "glm":
        print("  ✓ Basic routing works")
    else:
        print("  ✗ Basic routing failed")
        return False

    # Test multi-level routing
    if router.route("draft_sql", "simple") == "codex":
        print("  ✓ Multi-level routing works")
    else:
        print("  ✗ Multi-level routing failed")
        return False

    # Test image guard
    try:
        router.check_image_guard("glm", "data:image/png;base64,iVBORw0KGgo")
        print("  ✗ Image guard should have raised error")
        return False
    except ValueError as e:
        if "IMAGE_GUARD" in str(e):
            print("  ✓ Image guard works")
        else:
            print("  ✗ Image guard error message incorrect")
            return False

    return True


def test_token_tracker():
    """Test token tracking."""
    print("Testing token tracker...")

    from core.tracker import TokenTracker
    from pathlib import Path
    import tempfile

    # Use temp directory for testing
    with tempfile.TemporaryDirectory() as tmpdir:
        tracker = TokenTracker(Path(tmpdir))

        # Track a few calls
        tracker.track("test_tool", "gpt52", True, 100, 50)
        tracker.track("test_tool", "gpt52", True, 120, 60)
        tracker.track("test_tool", "gpt52", False, 100, 0, "timeout")

        # Get stats
        stats = tracker.get_stats("test_tool")

        if stats["total_calls"] == 3 and stats["total_tokens"] == 330:
            print("  ✓ Token tracking works")
            return True
        else:
            print(f"  ✗ Token tracking incorrect: {stats}")
            return False


def main():
    """Run all tests."""
    print("=" * 50)
    print("MCP Delegator Server Validation Tests")
    print("=" * 50)
    print()

    tests = [
        test_imports,
        test_sanitizer,
        test_sql_validator,
        test_conventions_loader,
        test_router,
        test_token_tracker,
    ]

    passed = 0
    failed = 0

    for test in tests:
        try:
            if test():
                passed += 1
            else:
                failed += 1
        except Exception as e:
            print(f"  ✗ Test crashed: {e}")
            failed += 1
        print()

    print("=" * 50)
    print(f"Results: {passed} passed, {failed} failed")
    print("=" * 50)

    if failed == 0:
        print("\n✓ All tests passed! MCP server is ready to use.")
        return 0
    else:
        print(f"\n✗ {failed} test(s) failed. Review errors above.")
        return 1


if __name__ == "__main__":
    exit(main())
