#!/usr/bin/env bash
#
# uninstall-user-daemon.sh — Uninstall the solpay-daemon launchd user agent.
#
# Usage:
#   ./uninstall-user-daemon.sh [--label LABEL] [--keep-state] [--keep-logs]
#
# This script:
#   1. Stops the running daemon via launchctl
#   2. Removes the launchd plist
#   3. Optionally cleans up state files and logs
#
set -euo pipefail

LABEL="com.agentpay.solpay-daemon"
KEEP_STATE=false
KEEP_LOGS=false
SOLPAY_HOME="${HOME}/.solpay"

# Parse arguments
while [[ $# -gt 0 ]]; do
  case "$1" in
    --label)
      LABEL="$2"
      shift 2
      ;;
    --keep-state)
      KEEP_STATE=true
      shift
      ;;
    --keep-logs)
      KEEP_LOGS=true
      shift
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

PLIST_DIR="${HOME}/Library/LaunchAgents"
PLIST_PATH="${PLIST_DIR}/${LABEL}.plist"

# Stop and unload the service
if launchctl list "${LABEL}" &>/dev/null; then
  echo "Stopping ${LABEL}..."
  launchctl bootout "gui/$(id -u)/${LABEL}" 2>/dev/null || true
  echo "Service stopped."
else
  echo "Service ${LABEL} is not loaded."
fi

# Remove plist
if [[ -f "${PLIST_PATH}" ]]; then
  echo "Removing plist at ${PLIST_PATH}..."
  rm -f "${PLIST_PATH}"
  echo "Plist removed."
else
  echo "No plist found at ${PLIST_PATH}."
fi

# Remove daemon socket
SOCKET_PATH="${SOLPAY_HOME}/run/daemon.sock"
if [[ -S "${SOCKET_PATH}" ]]; then
  echo "Removing daemon socket..."
  rm -f "${SOCKET_PATH}"
fi

# Optionally clean up state
if [[ "${KEEP_STATE}" == "false" ]]; then
  STATE_DIR="${SOLPAY_HOME}/state"
  if [[ -d "${STATE_DIR}" ]]; then
    echo "Removing state directory at ${STATE_DIR}..."
    rm -rf "${STATE_DIR}"
    echo "State removed."
  fi
else
  echo "Keeping state files (--keep-state)."
fi

# Optionally clean up logs
if [[ "${KEEP_LOGS}" == "false" ]]; then
  LOG_DIR="${SOLPAY_HOME}/logs"
  if [[ -d "${LOG_DIR}" ]]; then
    echo "Removing log directory at ${LOG_DIR}..."
    rm -rf "${LOG_DIR}"
    echo "Logs removed."
  fi
else
  echo "Keeping log files (--keep-logs)."
fi

echo "Daemon uninstalled."
