#!/usr/bin/env bash
# Bisection script to find which test creates unwanted files/state
# Usage: ./find-polluter.sh <file_or_dir_to_check> <test_pattern>
# Example: ./find-polluter.sh 'packages/core/.git' 'src/**/*.test.ts'

set -e

if [ $# -ne 2 ]; then
  echo "Usage: $0 <file_to_check> <test_pattern>"
  echo "Example: $0 'packages/core/.git' 'src/**/*.test.ts'"
  exit 1
fi

POLLUTION_CHECK="$1"
TEST_PATTERN="$2"

echo "🔍 Searching for test that creates: $POLLUTION_CHECK"
echo "Test pattern: $TEST_PATTERN"
echo ""

# Get list of test files.
# C80-22: find -path has no '**' semantics — collapse runs of '*' so
# 'src/**/*.test.ts' matches files at ANY depth (find's '*' already crosses
# '/'), and expand '/**/' to also cover zero directory levels.
FIND_PATTERN="${TEST_PATTERN//\*\*\/\*/*}"
FIND_PATTERN="${FIND_PATTERN//\*\*\/\//*/}"
FIND_PATTERN="${FIND_PATTERN//\/**\//}"
FIND_PATTERN="${FIND_PATTERN//\*\*/*}"
# find prints './'-prefixed paths; a pattern must match the WHOLE path.
case "$FIND_PATTERN" in
  ./*|/*|\**) ;;
  *) FIND_PATTERN="./$FIND_PATTERN" ;;
esac
TEST_FILES=$(find . -path "$FIND_PATTERN" | sort)
TOTAL=$(printf '%s\n' "$TEST_FILES" | grep -c . | tr -d ' ')

echo "Found $TOTAL test files"
echo ""

# Neither case runs a single test, so neither may end in "all clean".
if [ "$TOTAL" -eq 0 ]; then
  echo "No file matches the pattern: nothing was tested."
  exit 2
fi
if [ -e "$POLLUTION_CHECK" ]; then
  echo "$POLLUTION_CHECK already exists: remove it, then run again."
  exit 2
fi

COUNT=0
# C80-22: iterate line-wise — `for x in $files` splits on whitespace and
# breaks test filenames containing spaces.
while IFS= read -r TEST_FILE; do
  [ -z "$TEST_FILE" ] && continue
  COUNT=$((COUNT + 1))

  echo "[$COUNT/$TOTAL] Testing: $TEST_FILE"

  # Run the test
  npm test "$TEST_FILE" > /dev/null 2>&1 || true

  # Check if pollution appeared
  if [ -e "$POLLUTION_CHECK" ]; then
    echo ""
    echo "🎯 FOUND POLLUTER!"
    echo "   Test: $TEST_FILE"
    echo "   Created: $POLLUTION_CHECK"
    echo ""
    echo "Pollution details:"
    ls -la "$POLLUTION_CHECK"
    echo ""
    echo "To investigate:"
    echo "  npm test $TEST_FILE    # Run just this test"
    echo "  cat $TEST_FILE         # Review test code"
    exit 1
  fi
done <<< "$TEST_FILES"

echo ""
echo "✅ No polluter found - all tests clean!"
exit 0
