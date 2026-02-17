#!/bin/bash
set -e

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
VENV_DIR="$PROJECT_DIR/ukit/mcp/.venv"
PORTABLE_PYTHON_DIR="$PROJECT_DIR/ukit/mcp/.python"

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
        echo -e "${YELLOW}⚠ Python 3.10+ not found. Downloading portable Python...${NC}"

        # Detect OS and architecture
        OS=$(uname -s | tr '[:upper:]' '[:lower:]')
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
                echo "   Please install Python manually:"
                echo "   macOS:  brew install python@3.12"
                echo "   Ubuntu: sudo apt install python3.12 python3.12-venv"
                exit 1
                ;;
        esac

        # Download and extract
        mkdir -p "$PORTABLE_PYTHON_DIR"
        echo -e "   Downloading Python 3.12..."
        curl -L -o "/tmp/python.tar.gz" "$PYTHON_URL"
        echo -e "   Extracting..."
        tar -xzf "/tmp/python.tar.gz" -C "$PORTABLE_PYTHON_DIR" --strip-components=1
        rm "/tmp/python.tar.gz"

        PYTHON_CMD="$PORTABLE_PYTHON_DIR/bin/python3"
        echo -e "   ${GREEN}✓ Downloaded and installed portable Python 3.12${NC}"
    fi
fi

PYTHON_VERSION=$($PYTHON_CMD --version)
echo -e "   ${GREEN}✓ Using $PYTHON_VERSION${NC}"

# 2. Create virtual environment
echo -e "${YELLOW}[2/5] Setting up virtual environment...${NC}"
if [ -d "$VENV_DIR" ]; then
    echo -e "   ${GREEN}✓ Virtual environment exists${NC}"
else
    $PYTHON_CMD -m venv "$VENV_DIR"
    echo -e "   ${GREEN}✓ Created virtual environment with $PYTHON_VERSION${NC}"
fi

"$VENV_DIR/bin/pip" install -q --upgrade pip
"$VENV_DIR/bin/pip" install -q -r "$PROJECT_DIR/ukit/mcp/delegator/requirements.txt"
echo -e "   ${GREEN}✓ Dependencies installed${NC}"

# 3. Check .env file
echo -e "${YELLOW}[3/5] Checking environment configuration...${NC}"
if [ ! -f "$PROJECT_DIR/ukit/.env" ]; then
    if [ -f "$PROJECT_DIR/ukit/.env.example" ]; then
        cp "$PROJECT_DIR/ukit/.env.example" "$PROJECT_DIR/ukit/.env"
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
    if grep -q "^$KEY=your-" "$PROJECT_DIR/ukit/.env" 2>/dev/null || ! grep -q "^$KEY=" "$PROJECT_DIR/ukit/.env" 2>/dev/null; then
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
    config = load_config('$PROJECT_DIR/ukit/mcp/delegator/config.yaml', '$PROJECT_DIR/ukit/.env')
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
SETUP_FAILED=0

# Ensure settings directory exists
mkdir -p "$(dirname "$SETTINGS")"

# Create settings file if it doesn't exist
if [ ! -f "$SETTINGS" ]; then
    echo '{"mcpServers": {}}' > "$SETTINGS"
    echo -e "   ${GREEN}✓ Created settings.local.json${NC}"
fi

# Add mcpServers configuration using jq
if ! grep -q "delegator" "$SETTINGS" 2>/dev/null; then
    echo -e "   ${YELLOW}⚠ Adding MCP server to settings.local.json...${NC}"

    if command -v jq &>/dev/null; then
        # Use jq to merge the mcpServers configuration
        MCP_CONFIG='{
            "delegator": {
                "command": "./ukit/mcp/.venv/bin/python",
                "args": ["./ukit/mcp/delegator/server.py"]
            }
        }'
        jq --argjson mcp "$MCP_CONFIG" '.mcpServers += $mcp' "$SETTINGS" > "$SETTINGS.tmp" && mv "$SETTINGS.tmp" "$SETTINGS"
        echo -e "   ${GREEN}✓ MCP server added to settings.local.json${NC}"
    else
        echo -e "   ${YELLOW}⚠ jq not found. Installing via homebrew...${NC}"
        if command -v brew &>/dev/null; then
            brew install -q jq
            jq --argjson mcp "$MCP_CONFIG" '.mcpServers += $mcp' "$SETTINGS" > "$SETTINGS.tmp" && mv "$SETTINGS.tmp" "$SETTINGS"
            echo -e "   ${GREEN}✓ MCP server added to settings.local.json${NC}"
        else
            echo -e "   ${RED}❌ Cannot auto-add: jq not available and brew not found${NC}"
            echo "   Please install jq manually or add mcpServers configuration manually"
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
            SETUP_FAILED=1
        fi
    fi
else
    echo -e "   ${GREEN}✓ MCP server registered in settings.local.json${NC}"
fi

# Final summary
echo ""
echo "================================"
echo -e "${GREEN}  ✓ Setup Complete!${NC}"
echo "================================"
echo ""
echo "Next steps:"
if [ $MISSING -eq 1 ]; then
    echo "  1. Edit ukit/.env and add your API keys"
fi
if [ ${SETUP_FAILED:-0} -eq 1 ]; then
    echo "  2. Add mcpServers to .claude/settings.local.json (see above)"
fi
echo "  3. Restart Claude Code"
echo "  4. MCP tools will be available automatically"
echo ""
echo "To verify:"
echo "  Open Claude Code and check for 'delegator' in available tools"
echo ""
echo "To remove MCP:"
echo "  rm -rf ukit/mcp/.venv ukit/mcp/.python ukit/.env"
echo "  Remove mcpServers from settings.local.json"
echo ""
