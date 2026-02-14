#!/bin/bash

# Script khởi tạo docs cho project mới
# Usage: ./init-project-docs.sh "Project Name"

PROJECT_NAME=${1:-"New Project"}
AUTHOR=${2:-$(git config user.name 2>/dev/null || echo "Developer")}
DATE=$(date +%Y-%m-%d)

echo "🚀 Initializing docs for: $PROJECT_NAME"
echo "📅 Date: $DATE"
echo "👤 Author: $AUTHOR"
echo ""

# Kiểm tra đã có docs/ chưa
if [ -d "./docs" ]; then
    echo "⚠️  Warning: docs/ folder already exists!"
    read -p "Overwrite? (y/N): " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Yy]$ ]]; then
        echo "❌ Cancelled"
        exit 1
    fi
    rm -rf ./docs
fi

# Tạo cấu trúc
echo "📁 Creating folder structure..."
mkdir -p docs/{architecture,agents/prompts,standards,workflows,context,guides,models,integrations}

# Copy templates
SKILL_DIR="$HOME/.claude/skills/docs-manager/templates"

echo "📄 Creating files from templates..."

# Function replace placeholders
replace_placeholders() {
    local file=$1
    sed "s/{{PROJECT_NAME}}/$PROJECT_NAME/g; s/{{AUTHOR}}/$AUTHOR/g; s/{{DATE}}/$DATE/g" "$file"
}

# Copy và replace
replace_placeholders "$SKILL_DIR/README.md.template" > docs/README.md
replace_placeholders "$SKILL_DIR/project.md.template" > docs/project.md
replace_placeholders "$SKILL_DIR/memory.md.template" > docs/memory.md
replace_placeholders "$SKILL_DIR/agent-roles.md.template" > docs/agents/agent-roles.md
replace_placeholders "$SKILL_DIR/coding-conventions.md.template" > docs/standards/coding-conventions.md
replace_placeholders "$SKILL_DIR/onboarding.md.template" > docs/guides/onboarding.md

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
echo "  1. Edit docs/project.md - Add project details"
echo "  2. Edit docs/standards/coding-conventions.md - Customize conventions"
echo "  3. Edit docs/architecture/overview.md - Document architecture"
echo ""
echo "🤖 AI agents can now read docs/ to understand your project!"
