#!/usr/bin/env bash
#
# install-user-daemon.sh — Install the solpay-daemon as a macOS launchd user agent.
#
# Usage:
#   ./install-user-daemon.sh [--label LABEL] [--daemon-bin PATH] [--daemon-socket PATH]
#                            [--state-file PATH] [--vault-password-stdin]
#
# This script:
#   1. Copies the daemon binary and runner script to ~/.solpay/bin/
#   2. Generates a launchd plist from the template
#   3. Loads the agent via launchctl
#   4. Optionally stores the vault password in macOS Keychain
#
set -euo pipefail

LABEL="com.agentpay.solpay-daemon"
DAEMON_BIN=""
RUNNER_SCRIPT=""
DAEMON_SOCKET=""
STATE_FILE=""
VAULT_PASSWORD_STDIN=false
LOG_DIR=""
SOLPAY_HOME="${HOME}/.solpay"

# Parse arguments
while [[ $# -gt 0 ]]; do
  case "$1" in
    --label)
      LABEL="$2"
      shift 2
      ;;
    --daemon-bin)
      DAEMON_BIN="$2"
      shift 2
      ;;
    --runner)
      RUNNER_SCRIPT="$2"
      shift 2
      ;;
    --daemon-socket)
      DAEMON_SOCKET="$2"
      shift 2
      ;;
    --state-file)
      STATE_FILE="$2"
      shift 2
      ;;
    --vault-password-stdin)
      VAULT_PASSWORD_STDIN=true
      shift
      ;;
    --log-dir)
      LOG_DIR="$2"
      shift 2
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

# Defaults
BIN_DIR="${SOLPAY_HOME}/bin"
RUN_DIR="${SOLPAY_HOME}/run"
STATE_DIR="${SOLPAY_HOME}/state"
LOG_DIR="${LOG_DIR:-${SOLPAY_HOME}/logs}"
DAEMON_SOCKET="${DAEMON_SOCKET:-${RUN_DIR}/daemon.sock}"
STATE_FILE="${STATE_FILE:-${STATE_DIR}/daemon-state.enc}"
PLIST_DIR="${HOME}/Library/LaunchAgents"
PLIST_PATH="${PLIST_DIR}/${LABEL}.plist"

# Resolve daemon binary
if [[ -z "${DAEMON_BIN}" ]]; then
  DAEMON_BIN="${BIN_DIR}/solpay-daemon"
fi

if [[ ! -f "${DAEMON_BIN}" ]]; then
  echo "Error: daemon binary not found at ${DAEMON_BIN}" >&2
  echo "Run 'cargo build --release' or the installer first." >&2
  exit 1
fi

# Create directories
mkdir -p "${BIN_DIR}" "${RUN_DIR}" "${STATE_DIR}" "${LOG_DIR}" "${PLIST_DIR}"

# Copy runner script if provided
EFFECTIVE_RUNNER=""
if [[ -n "${RUNNER_SCRIPT}" && -f "${RUNNER_SCRIPT}" ]]; then
  INSTALLED_RUNNER="${BIN_DIR}/run-solpay-daemon.sh"
  cp "${RUNNER_SCRIPT}" "${INSTALLED_RUNNER}"
  chmod +x "${INSTALLED_RUNNER}"
  EFFECTIVE_RUNNER="${INSTALLED_RUNNER}"
fi

# Stop existing service if loaded
if launchctl list "${LABEL}" &>/dev/null; then
  echo "Stopping existing ${LABEL} service..."
  launchctl bootout "gui/$(id -u)/${LABEL}" 2>/dev/null || true
fi

# Generate plist
echo "Generating launchd plist at ${PLIST_PATH}..."

if [[ -n "${EFFECTIVE_RUNNER}" ]]; then
  PROGRAM_ARGS="        <string>${EFFECTIVE_RUNNER}</string>"
else
  PROGRAM_ARGS="        <string>${DAEMON_BIN}</string>
        <string>--foreground</string>
        <string>--daemon-socket</string>
        <string>${DAEMON_SOCKET}</string>
        <string>--state-file</string>
        <string>${STATE_FILE}</string>"
fi

cat > "${PLIST_PATH}" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>${LABEL}</string>
    <key>ProgramArguments</key>
    <array>
${PROGRAM_ARGS}
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>StandardOutPath</key>
    <string>${LOG_DIR}/daemon.log</string>
    <key>StandardErrorPath</key>
    <string>${LOG_DIR}/daemon.err</string>
</dict>
</plist>
PLIST

# Load the service
echo "Loading ${LABEL} via launchctl..."
launchctl bootstrap "gui/$(id -u)" "${PLIST_PATH}"

echo "Daemon installed and started."
echo "  Label:   ${LABEL}"
echo "  Socket:  ${DAEMON_SOCKET}"
echo "  State:   ${STATE_FILE}"
echo "  Logs:    ${LOG_DIR}"
echo "  Plist:   ${PLIST_PATH}"
