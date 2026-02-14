#!/bin/bash
# SessionStart hook: Check project health and output reminders
# Runs at the start of every session to ensure dev tooling is ready

PROJECT_DIR="${CLAUDE_PROJECT_DIR:-.}"

ISSUES=()

# Check for formatter
if [ ! -f "$PROJECT_DIR/node_modules/.bin/prettier" ] && \
   [ ! -f "$PROJECT_DIR/node_modules/.bin/biome" ] && \
   ! command -v prettier &>/dev/null; then
  ISSUES+=("- No code formatter found. Suggest: yarn add -D prettier")
fi

# Check for linter
if [ ! -f "$PROJECT_DIR/node_modules/.bin/eslint" ] && \
   [ ! -f "$PROJECT_DIR/node_modules/.bin/biome" ]; then
  ISSUES+=("- No linter found. Suggest: yarn add -D eslint")
fi

# Check for test framework
if [ ! -f "$PROJECT_DIR/node_modules/.bin/vitest" ] && \
   [ ! -f "$PROJECT_DIR/node_modules/.bin/jest" ]; then
  ISSUES+=("- No test framework found. Suggest: yarn add -D vitest")
fi

# Check if node_modules exists
if [ ! -d "$PROJECT_DIR/node_modules" ]; then
  ISSUES+=("- node_modules not found. Run: yarn install")
fi

# Check for .gitignore
if [ ! -f "$PROJECT_DIR/.gitignore" ]; then
  ISSUES+=("- No .gitignore found")
fi

# Output results
if [ ${#ISSUES[@]} -gt 0 ]; then
  echo "PROJECT HEALTH CHECK — issues found:"
  for issue in "${ISSUES[@]}"; do
    echo "$issue"
  done
  echo ""
  echo "Ask the user if they want to fix these before starting work."
fi

exit 0
