#!/bin/bash
set -e

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(pwd)"
VENV_DIR="$PROJECT_DIR/.claude/ukit/mcp/.venv"
PORTABLE_PYTHON_DIR="$PROJECT_DIR/.claude/ukit/mcp/.python"

echo "================================"
echo "  UKit MCP Delegator Setup"
echo "================================"
echo "Optional — UKit works 100% without this."
echo ""

# 1. Check Python
echo -e "${YELLOW}[1/5] Checking Python...${NC}"

# Try to find Python 3.12, 3.11, or 3.10 (in order of preference)
PYTHON_CMD=""
for py_version in python3.12 python3.11 python3.10 python3; do
    if command -v $py_version &>/dev/null; then
        if $py_version -c 'import sys; exit(0 if sys.version_info >= (3,10) else 1)' 2>/dev/null; then
            PYTHON_CMD=$py_version
            break
        fi
    fi
done

# If no system Python found, check for portable Python or download it
if [ -z "$PYTHON_CMD" ]; then
    if [ -f "$PORTABLE_PYTHON_DIR/bin/python3" ]; then
        PYTHON_CMD="$PORTABLE_PYTHON_DIR/bin/python3"
        echo -e "   ${GREEN}✓ Using portable Python${NC}"
    else
        echo -e "${YELLOW}⚠ Python 3.10+ not found on system.${NC}"
        echo ""
        echo -e "   ${YELLOW}Tip: For best experience, install Python 3.12 natively:${NC}"

        OS=$(uname -s | tr '[:upper:]' '[:lower:]')
        case "$OS" in
            darwin)
                echo -e "        ${GREEN}brew install python@3.12${NC}"
                ;;
            linux)
                echo -e "        ${GREEN}sudo apt install python3.12 python3.12-venv${NC}"
                ;;
        esac

        echo ""
        echo -e "   ${YELLOW}Downloading portable Python 3.12 as fallback...${NC}"

        ARCH=$(uname -m)

        # Map to Python standalone build names
        case "$OS" in
            darwin)
                if [ "$ARCH" = "arm64" ]; then
                    PYTHON_URL="https://github.com/indygreg/python-build-standalone/releases/download/20241016/cpython-3.12.7+20241016-aarch64-apple-darwin-install_only_stripped.tar.gz"
                else
                    PYTHON_URL="https://github.com/indygreg/python-build-standalone/releases/download/20241016/cpython-3.12.7+20241016-x86_64-apple-darwin-install_only_stripped.tar.gz"
                fi
                ;;
            linux)
                PYTHON_URL="https://github.com/indygreg/python-build-standalone/releases/download/20241016/cpython-3.12.7+20241016-x86_64-unknown-linux-gnu-install_only_stripped.tar.gz"
                ;;
            *)
                echo -e "${RED}❌ Unsupported OS: $OS${NC}"
                echo "   Please install Python 3.12 manually:"
                echo "   https://www.python.org/downloads/"
                exit 1
                ;;
        esac

        # Download and extract
        mkdir -p "$PORTABLE_PYTHON_DIR"
        echo -e "   Downloading..."
        curl -sL -o "/tmp/python.tar.gz" "$PYTHON_URL"
        echo -e "   Extracting..."
        tar -xzf "/tmp/python.tar.gz" -C "$PORTABLE_PYTHON_DIR" --strip-components=1
        rm -f "/tmp/python.tar.gz"

        PYTHON_CMD="$PORTABLE_PYTHON_DIR/bin/python3"
        echo -e "   ${GREEN}✓ Portable Python 3.12 installed${NC}"
    fi
fi

PYTHON_VERSION=$($PYTHON_CMD --version)
echo -e "   ${GREEN}✓ Using $PYTHON_VERSION${NC}"

# 2. Create virtual environment
echo -e "${YELLOW}[2/5] Setting up virtual environment...${NC}"
VENV_STALE=0
if [ -d "$VENV_DIR" ]; then
    # Verify the venv's Python is still valid (not stale from a version change)
    if "$VENV_DIR/bin/python" --version &>/dev/null; then
        echo -e "   ${GREEN}✓ Virtual environment exists and is valid${NC}"
    else
        echo -e "   ${YELLOW}⚠ Virtual environment is stale (Python version changed). Recreating...${NC}"
        rm -rf "$VENV_DIR"
        VENV_STALE=1
    fi
fi

if [ ! -d "$VENV_DIR" ]; then
    $PYTHON_CMD -m venv "$VENV_DIR"
    if [ $VENV_STALE -eq 1 ]; then
        echo -e "   ${GREEN}✓ Recreated virtual environment with $PYTHON_VERSION${NC}"
    else
        echo -e "   ${GREEN}✓ Created virtual environment with $PYTHON_VERSION${NC}"
    fi
fi

"$VENV_DIR/bin/pip" install -q --upgrade pip
"$VENV_DIR/bin/pip" install -q -r "$PROJECT_DIR/.claude/ukit/mcp/delegator/requirements.txt"
echo -e "   ${GREEN}✓ Dependencies installed${NC}"

# 3. Check .env file
echo -e "${YELLOW}[3/5] Checking environment configuration...${NC}"
if [ ! -f "$PROJECT_DIR/.claude/ukit/.env" ]; then
    if [ -f "$PROJECT_DIR/.claude/ukit/.env.example" ]; then
        cp "$PROJECT_DIR/.claude/ukit/.env.example" "$PROJECT_DIR/.claude/ukit/.env"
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
    # Check if key is missing
    if ! grep -q "^$KEY=" "$PROJECT_DIR/.claude/ukit/.env" 2>/dev/null; then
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
sys.path.insert(0, '$PROJECT_DIR/.claude/ukit/mcp/delegator')
try:
    from core.config import load_config
    config = load_config('$PROJECT_DIR/.claude/ukit/mcp/delegator/config.yaml', '$PROJECT_DIR/.claude/ukit/.env')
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

if [ ! -f "$SETTINGS" ]; then
    echo "{}" > "$SETTINGS"
fi

REGISTER_RESULT=$(
    "$PYTHON_CMD" - "$SETTINGS" "./.claude/ukit/mcp/.venv/bin/python" "./.claude/ukit/mcp/delegator/server.py" <<'PY'
import json
import sys
from pathlib import Path

settings_path = Path(sys.argv[1])
command = sys.argv[2]
server_arg = sys.argv[3]

def emit(message: str) -> None:
    print(message)

try:
    raw = settings_path.read_text(encoding='utf-8')
    data = json.loads(raw) if raw.strip() else {}
except Exception as exc:
    emit(f"ERROR: invalid JSON in {settings_path}: {exc}")
    raise SystemExit(0)

if not isinstance(data, dict):
    emit(f"ERROR: expected JSON object in {settings_path}")
    raise SystemExit(0)

mcp_servers = data.get('mcpServers')
if not isinstance(mcp_servers, dict):
    mcp_servers = {}
    data['mcpServers'] = mcp_servers

desired = {
    'command': command,
    'args': [server_arg],
}

existing = mcp_servers.get('delegator')
if existing == desired:
    emit('UNCHANGED')
    raise SystemExit(0)

mcp_servers['delegator'] = desired
settings_path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
emit('UPDATED')
PY
)

if [ "$REGISTER_RESULT" = "UPDATED" ]; then
    echo -e "   ${GREEN}✓ Added/updated delegator MCP server in settings.local.json${NC}"
elif [ "$REGISTER_RESULT" = "UNCHANGED" ]; then
    echo -e "   ${GREEN}✓ MCP server already registered in settings.local.json${NC}"
else
    echo -e "   ${YELLOW}⚠ Could not auto-update settings.local.json: ${REGISTER_RESULT}${NC}"
    echo -e "   ${YELLOW}⚠ Please update .claude/settings.local.json manually${NC}"
fi

# Final summary
echo ""
echo "================================"
echo -e "${GREEN}  ✓ Setup Complete!${NC}"
echo "================================"
echo ""
echo "Next steps:"
if [ $MISSING -eq 1 ]; then
    echo "  1. Edit .claude/ukit/.env and add your API keys"
fi
echo "  1. Restart Claude Code"
echo "  2. MCP tools will be available automatically"
echo ""
echo "To verify:"
echo "  Open Claude Code and check for 'delegator' in available tools"
echo ""
echo "To remove MCP:"
echo "  rm -rf .claude/ukit/mcp/.venv .claude/ukit/mcp/.python .claude/ukit/.env"
echo "  Remove mcpServers from settings.local.json"
echo ""
