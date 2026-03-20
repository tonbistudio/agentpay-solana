#!/bin/bash
set -euo pipefail

# AgentPay Solana SDK Installer
# Usage: curl -fsSL <url>/installer.sh | bash

echo "=========================================="
echo "  AgentPay Solana SDK Installer"
echo "=========================================="
echo ""

INSTALL_DIR="$HOME/.solpay"
BIN_DIR="$INSTALL_DIR/bin"
REPO_URL="https://github.com/tonbistudio/agentpay-solana"

# Check prerequisites
check_prereq() {
    if ! command -v "$1" &>/dev/null; then
        echo "ERROR: $1 is required but not installed."
        echo "Install $1 and try again."
        exit 1
    fi
}

check_prereq "node"
check_prereq "cargo"
check_prereq "git"

NODE_VERSION=$(node --version | cut -d. -f1 | tr -d 'v')
if [ "$NODE_VERSION" -lt 20 ]; then
    echo "ERROR: Node.js 20+ required (found: $(node --version))"
    exit 1
fi

echo "Prerequisites OK (node $(node --version), cargo $(cargo --version | head -1))"
echo ""

# Clone or update
if [ -d "$INSTALL_DIR/repo" ]; then
    echo "Updating existing installation..."
    cd "$INSTALL_DIR/repo"
    git pull --ff-only
else
    echo "Cloning AgentPay Solana SDK..."
    mkdir -p "$INSTALL_DIR"
    git clone "$REPO_URL" "$INSTALL_DIR/repo"
    cd "$INSTALL_DIR/repo"
fi

# Install dependencies
echo "Installing dependencies..."
if command -v pnpm &>/dev/null; then
    pnpm install
else
    npm install
fi

# Build TypeScript
echo "Building TypeScript CLI..."
npx tsup

# Build Rust
echo "Building Rust binaries (release)..."
cargo build --workspace --release

# Install binaries
echo "Installing binaries..."
mkdir -p "$BIN_DIR"
for bin in solpay-daemon solpay-system-keychain vault-cli-admin vault-cli-agent; do
    src="target/release/$bin"
    if [ -f "$src" ]; then
        cp "$src" "$BIN_DIR/"
        chmod +x "$BIN_DIR/$bin"
    fi
done

# Create solpay launcher
cat > "$BIN_DIR/solpay" <<'LAUNCHER'
#!/bin/sh
exec node "$HOME/.solpay/repo/dist/cli.cjs" "$@"
LAUNCHER
chmod +x "$BIN_DIR/solpay"

echo ""
echo "=========================================="
echo "  Installation Complete!"
echo "=========================================="
echo ""
echo "Add to your shell profile:"
echo "  export PATH=\"\$HOME/.solpay/bin:\$PATH\""
echo ""
echo "Then run:"
echo "  solpay admin setup"
echo ""
