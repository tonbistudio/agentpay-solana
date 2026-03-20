#!/usr/bin/env bash
#
# run-solpay-daemon.sh — Wrapper script to launch the solpay-daemon.
#
# Intended to be referenced from the launchd plist ProgramArguments.
# Sets up the environment and exec's the daemon binary so launchd
# can manage the process lifecycle directly.
#
# Environment variables (set in the plist or inherited):
#   SOLPAY_HOME          — Base directory (default: ~/.solpay)
#   SOLPAY_DAEMON_BIN    — Path to solpay-daemon binary
#   SOLPAY_DAEMON_SOCKET — Unix socket path for the daemon
#   SOLPAY_STATE_FILE    — Encrypted state file path
#   SOLPAY_LOG_DIR       — Log directory
#
set -euo pipefail

SOLPAY_HOME="${SOLPAY_HOME:-${HOME}/.solpay}"
BIN_DIR="${SOLPAY_HOME}/bin"
RUN_DIR="${SOLPAY_HOME}/run"
STATE_DIR="${SOLPAY_HOME}/state"
LOG_DIR="${SOLPAY_LOG_DIR:-${SOLPAY_HOME}/logs}"

DAEMON_BIN="${SOLPAY_DAEMON_BIN:-${BIN_DIR}/solpay-daemon}"
DAEMON_SOCKET="${SOLPAY_DAEMON_SOCKET:-${RUN_DIR}/daemon.sock}"
STATE_FILE="${SOLPAY_STATE_FILE:-${STATE_DIR}/daemon-state.enc}"

# Ensure directories exist
mkdir -p "${RUN_DIR}" "${STATE_DIR}" "${LOG_DIR}"

# Verify daemon binary exists
if [[ ! -x "${DAEMON_BIN}" ]]; then
  echo "Error: daemon binary not found or not executable at ${DAEMON_BIN}" >&2
  exit 1
fi

# Clean up stale socket if present
if [[ -S "${DAEMON_SOCKET}" ]]; then
  rm -f "${DAEMON_SOCKET}"
fi

# Add the solpay bin dir to PATH so the daemon can find helper binaries
export PATH="${BIN_DIR}:${PATH}"

# Exec the daemon so launchd manages the PID directly
exec "${DAEMON_BIN}" \
  --foreground \
  --daemon-socket "${DAEMON_SOCKET}" \
  --state-file "${STATE_FILE}"
