#!/bin/bash
# PostToolUse hook: Auto-format files after Edit/Write
# Matched on: Edit|Write
# Runs formatter if available (prettier, biome, or dprint)

INPUT=$(cat)
FILE_PATH=$(echo "$INPUT" | jq -r '.tool_input.file_path // empty')

if [ -z "$FILE_PATH" ]; then
  exit 0
fi

# Only format known source file types
case "$FILE_PATH" in
  *.js|*.ts|*.jsx|*.tsx|*.json|*.css|*.scss|*.html|*.md|*.yaml|*.yml|*.vue|*.svelte)
    ;;
  *)
    exit 0
    ;;
esac

# Check if file exists
if [ ! -f "$FILE_PATH" ]; then
  exit 0
fi

PROJECT_DIR="${CLAUDE_PROJECT_DIR:-.}"

# Try formatters in priority order
if [ -f "$PROJECT_DIR/node_modules/.bin/prettier" ]; then
  "$PROJECT_DIR/node_modules/.bin/prettier" --write "$FILE_PATH" 2>/dev/null
elif command -v prettier &>/dev/null; then
  prettier --write "$FILE_PATH" 2>/dev/null
elif [ -f "$PROJECT_DIR/node_modules/.bin/biome" ]; then
  "$PROJECT_DIR/node_modules/.bin/biome" format --write "$FILE_PATH" 2>/dev/null
elif command -v biome &>/dev/null; then
  biome format --write "$FILE_PATH" 2>/dev/null
fi

# Always succeed — formatting is best-effort
exit 0
