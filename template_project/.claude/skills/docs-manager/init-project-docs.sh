#!/bin/bash
set -euo pipefail

# Script khởi tạo docs cho project mới
# Usage: ./init-project-docs.sh "Project Name" [author]

PROJECT_NAME=${1:-"New Project"}
AUTHOR=${2:-$(git config user.name 2>/dev/null || echo "Developer")}
DATE=$(date +%Y-%m-%d)

echo "🚀 Initializing docs for: $PROJECT_NAME"
echo "📅 Date: $DATE"
echo "👤 Author: $AUTHOR"
echo ""

# C80-19: verify every template exists BEFORE touching ./docs — previously a
# missing template + redirect produced empty files while `rm -rf ./docs` had
# already destroyed the old docs (data loss).
# Templates ship next to this script: UKit installs skills inside the project,
# not under $HOME.
SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/templates"
TEMPLATES=(
    "README.md.template:docs/README.md"
    "project.md.template:docs/PROJECT.md"
    "memory.md.template:docs/MEMORY.md"
    "agent-roles.md.template:docs/agents/agent-roles.md"
    "coding-conventions.md.template:docs/standards/coding-conventions.md"
    "onboarding.md.template:docs/guides/onboarding.md"
)
missing=0
for pair in "${TEMPLATES[@]}"; do
    tpl="${pair%%:*}"
    if [ ! -f "$SKILL_DIR/$tpl" ]; then
        echo "❌ Missing template: $SKILL_DIR/$tpl" >&2
        missing=1
    fi
done
if [ "$missing" -ne 0 ]; then
    echo "❌ Templates incomplete — aborting without touching docs/" >&2
    exit 1
fi

# Kiểm tra đã có docs/ chưa
if [ -d "./docs" ]; then
    echo "⚠️  Warning: docs/ folder already exists!"
    read -p "Overwrite? (y/N): " -n 1 -r || true
    echo
    if [[ ! ${REPLY:-} =~ ^[Yy]$ ]]; then
        echo "❌ Cancelled"
        exit 1
    fi
    # C80-19: preserve the old tree by renaming it BEFORE any write — the
    # previous script ran `rm -rf ./docs` up front, so a failure destroyed docs.
    backup_dir="./docs.bak-$(date +%Y%m%d-%H%M%S)"
    mv "./docs" "$backup_dir"
    echo "🗂️  Previous docs preserved at $backup_dir (remove manually when satisfied)"
fi

# Tạo cấu trúc
echo "📁 Creating folder structure..."
mkdir -p docs/{architecture,agents/prompts,standards,workflows,context,guides,models,integrations}

echo "📄 Creating files from templates..."

# Escape replacement text for sed (&, \, |, /, newlines) — C80-19: an
# unescaped metachar in PROJECT_NAME/AUTHOR corrupted output or broke sed.
sed_escape() {
    printf '%s' "$1" | sed -e 's/[&|\\\/]/\\&/g'
}
PROJECT_NAME_E=$(sed_escape "$PROJECT_NAME")
AUTHOR_E=$(sed_escape "$AUTHOR")
DATE_E=$(sed_escape "$DATE")

replace_placeholders() {
    local file=$1
    sed "s/{{PROJECT_NAME}}/$PROJECT_NAME_E/g; s/{{AUTHOR}}/$AUTHOR_E/g; s/{{DATE}}/$DATE_E/g" "$file"
}

# Write to a temp file first; only install on success so a sed failure never
# leaves an empty/partial doc.
gen_doc() {
    local tpl=$1 dest=$2
    local tmp
    tmp=$(mktemp)
    replace_placeholders "$SKILL_DIR/$tpl" > "$tmp"
    mv "$tmp" "$dest"
}

for pair in "${TEMPLATES[@]}"; do
    tpl="${pair%%:*}"
    dest="${pair#*:}"
    gen_doc "$tpl" "$dest"
done

# Tạo empty files
echo "📝 Creating placeholder files..."
touch docs/architecture/{overview,tech-stack,data-model,api-design,deployment}.md
touch docs/agents/{orchestration,handoff-rules}.md
touch docs/agents/prompts/{architect,coder,debugger,orchestrator}.md
touch docs/standards/{commit-conventions,file-structure,error-handling,security}.md
touch docs/workflows/{development,debugging,testing,deployment,code-review}.md
touch docs/context/{business-rules,constraints,dependencies,known-issues}.md
touch docs/guides/{quick-start,troubleshooting,faq}.md
touch docs/models/{model-configs,model-selection,token-optimization,fallback-strategy}.md
touch docs/integrations/.gitkeep

echo ""
echo "✅ Docs initialized successfully!"
echo ""
echo "📝 Next steps:"
echo "  1. Edit docs/PROJECT.md - Add project details"
echo "  2. Edit docs/standards/coding-conventions.md - Customize conventions"
echo "  3. Edit docs/architecture/overview.md - Document architecture"
echo ""
echo "🤖 AI agents can now read docs/ to understand your project!"
