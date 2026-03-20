/**
 * LaunchDaemon plist generation — generates macOS launchd plist files for
 * the solpay daemon, with proper paths and environment.
 *
 * Solana version: uses solpay-daemon binary and ~/.solpay/ paths.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { SolpayConfig } from "../../packages/config/src/config.js";

export const LAUNCHD_LABEL = "com.agentpay.solpay-daemon";
export const LAUNCHD_RUNNER_SCRIPT_NAME = "run-solpay-daemon.sh";
export const LAUNCHD_INSTALL_SCRIPT_NAME = "install-user-daemon.sh";
export const LAUNCHD_UNINSTALL_SCRIPT_NAME = "uninstall-user-daemon.sh";

function defaultRustBinDir(): string {
  return path.join(os.homedir(), ".solpay", "bin");
}

function resolveRustBinDir(config?: SolpayConfig): string {
  return path.resolve(
    (config as Record<string, unknown> | undefined)?.rustBinDir as string || defaultRustBinDir(),
  );
}

export function resolveLaunchDaemonHelperScriptPath(
  scriptName: string,
  config?: SolpayConfig,
): string {
  const candidates = [
    path.join(resolveRustBinDir(config), scriptName),
    path.resolve(process.cwd(), "scripts/launchd", scriptName),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return candidates[0];
}

/**
 * Generate a macOS launchd plist XML for the solpay-daemon user agent.
 */
export function generateLaunchdPlist(options: {
  label?: string;
  daemonBin: string;
  runnerScript?: string;
  stateFile?: string;
  daemonSocket?: string;
  logDir?: string;
  environmentVariables?: Record<string, string>;
}): string {
  const label = options.label ?? LAUNCHD_LABEL;
  const logDir = options.logDir ?? path.join(os.homedir(), ".solpay", "logs");
  const stdoutPath = path.join(logDir, "daemon.log");
  const stderrPath = path.join(logDir, "daemon.err");

  const programArgs = options.runnerScript
    ? [options.runnerScript]
    : [options.daemonBin, "--foreground"];

  if (options.stateFile && !options.runnerScript) {
    programArgs.push("--state-file", options.stateFile);
  }
  if (options.daemonSocket && !options.runnerScript) {
    programArgs.push("--daemon-socket", options.daemonSocket);
  }

  const programArgsXml = programArgs
    .map((arg) => `        <string>${escapeXml(arg)}</string>`)
    .join("\n");

  let envSection = "";
  const envVars = options.environmentVariables ?? {};
  if (Object.keys(envVars).length > 0) {
    const entries = Object.entries(envVars)
      .map(
        ([key, value]) =>
          `            <key>${escapeXml(key)}</key>\n            <string>${escapeXml(value)}</string>`,
      )
      .join("\n");
    envSection = `    <key>EnvironmentVariables</key>\n    <dict>\n${entries}\n    </dict>\n`;
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>${escapeXml(label)}</string>
    <key>ProgramArguments</key>
    <array>
${programArgsXml}
    </array>
${envSection}    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>StandardOutPath</key>
    <string>${escapeXml(stdoutPath)}</string>
    <key>StandardErrorPath</key>
    <string>${escapeXml(stderrPath)}</string>
</dict>
</plist>
`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/gu, "&amp;")
    .replace(/</gu, "&lt;")
    .replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;")
    .replace(/'/gu, "&apos;");
}
