#!/bin/bash
set -e

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
VENV_DIR="$PROJECT_DIR/ukit/mcp/.venv"

echo "================================"
echo "  UKit MCP Delegator Setup"
echo "================================"
echo "Optional — UKit works 100% without this."
echo ""

# 1. Check Python
echo -e "${YELLOW}[1/5] Checking Python...${NC}"
if ! command -v python3 &>/dev/null; then
    echo -e "${RED}❌ Python 3 not found${NC}"
    echo "   macOS:  brew install python@3.11"
    echo "   Ubuntu: sudo apt install python3.11 python3.11-venv"
    exit 1
fi

if ! python3 -c 'import sys; exit(0 if sys.version_info >= (3,10) else 1)' 2>/dev/null; then
    echo -e "${RED}❌ Python 3.10+ required${NC}"
    echo "   Current: $(python3 --version)"
    exit 1
fi

echo -e "   ${GREEN}✓ $(python3 --version)${NC}"

# 2. Create virtual environment
echo -e "${YELLOW}[2/5] Setting up virtual environment...${NC}"
if [ -d "$VENV_DIR" ]; then
    echo -e "   ${GREEN}✓ Virtual environment exists${NC}"
else
    python3 -m venv "$VENV_DIR"
    echo -e "   ${GREEN}✓ Created virtual environment${NC}"
fi

"$VENV_DIR/bin/pip" install -q --upgrade pip
"$VENV_DIR/bin/pip" install -q -r "$PROJECT_DIR/ukit/mcp/delegator/requirements.txt"
echo -e "   ${GREEN}✓ Dependencies installed${NC}"

# 3. Check .env file
echo -e "${YELLOW}[3/5] Checking environment configuration...${NC}"
if [ ! -f "$PROJECT_DIR/.env" ]; then
    if [ -f "$PROJECT_DIR/.env.example" ]; then
        cp "$PROJECT_DIR/.env.example" "$PROJECT_DIR/.env"
        echo -e "   ${YELLOW}⚠ Created .env from .env.example${NC}"
        echo -e "   ${YELLOW}⚠ Edit .env and add your API keys${NC}"
    else
        echo -e "   ${RED}❌ .env.example not found${NC}"
        exit 1
    fi
else
    echo -e "   ${GREEN}✓ .env file exists${NC}"
fi

# Check if API keys are set
MISSING=0
for KEY in OPENAI_API_KEY GLM_API_KEY; do
    if grep -q "^$KEY=your-" "$PROJECT_DIR/.env" 2>/dev/null || ! grep -q "^$KEY=" "$PROJECT_DIR/.env" 2>/dev/null; then
        echo -e "   ${YELLOW}⚠ $KEY not set in .env${NC}"
        MISSING=1
    fi
done

if [ $MISSING -eq 0 ]; then
    echo -e "   ${GREEN}✓ API keys configured${NC}"
fi

# 4. Verify server can start
echo -e "${YELLOW}[4/5] Testing server configuration...${NC}"
HEALTH=$("$VENV_DIR/bin/python" -c "
import sys
sys.path.insert(0, '$PROJECT_DIR/ukit/mcp/delegator')
try:
    from core.config import load_config
    config = load_config('$PROJECT_DIR/ukit/mcp/delegator/config.yaml', '$PROJECT_DIR/.env')
    print('OK')
except FileNotFoundError as e:
    print(f'MISSING_FILE: {e}')
except ValueError as e:
    print(f'CONFIG_ERROR: {e}')
except Exception as e:
    print(f'ERROR: {e}')
" 2>&1)

if [ "$HEALTH" = "OK" ]; then
    echo -e "   ${GREEN}✓ Server configuration valid${NC}"
elif [[ "$HEALTH" == *"MISSING_FILE"* ]] || [[ "$HEALTH" == *"CONFIG_ERROR"* ]]; then
    echo -e "   ${YELLOW}⚠ ${HEALTH#*: }${NC}"
    echo -e "   ${YELLOW}⚠ Fix configuration and run setup again${NC}"
else
    echo -e "   ${YELLOW}⚠ Configuration issue: ${HEALTH}${NC}"
fi

# 5. Check Claude Code integration
echo -e "${YELLOW}[5/5] Checking Claude Code integration...${NC}"
SETTINGS="$PROJECT_DIR/.claude/settings.local.json"

if [ -f "$SETTINGS" ] && grep -q "delegator" "$SETTINGS" 2>/dev/null; then
    echo -e "   ${GREEN}✓ MCP server registered in settings.local.json${NC}"
else
    echo ""
    echo -e "   ${YELLOW}⚠ MANUAL STEP REQUIRED${NC}"
    echo -e "   ${YELLOW}   (protect-files.sh prevents auto-edit)${NC}"
    echo ""
    echo "   Add this to .claude/settings.local.json:"
    echo ""
    echo '   "mcpServers": {'
    echo '     "delegator": {'
    echo '       "command": "./ukit/mcp/.venv/bin/python",'
    echo '       "args": ["./ukit/mcp/delegator/server.py"]'
    echo '     }'
    echo '   }'
    echo ""
fi

# Final summary
echo ""
echo "================================"
echo -e "${GREEN}  ✓ Setup Complete!${NC}"
echo "================================"
echo ""
echo "Next steps:"
if [ $MISSING -eq 1 ]; then
    echo "  1. Edit .env and add your API keys"
fi
if [ ! -f "$SETTINGS" ] || ! grep -q "delegator" "$SETTINGS" 2>/dev/null; then
    echo "  2. Add mcpServers to .claude/settings.local.json (see above)"
fi
echo "  3. Restart Claude Code"
echo "  4. MCP tools will be available automatically"
echo ""
echo "To verify:"
echo "  Open Claude Code and check for 'delegator' in available tools"
echo ""
echo "To remove MCP:"
echo "  rm -rf ukit/mcp/ .env"
echo "  Remove mcpServers from settings.local.json"
echo ""
