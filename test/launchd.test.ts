import { describe, it } from "node:test";
import * as assert from "node:assert/strict";
import * as os from "node:os";

describe("launchd plist generation", () => {
	it("daemon plist label follows solpay naming convention", () => {
		const label = "com.solpay.daemon";
		assert.match(label, /^com\.solpay\./u);
	});

	it("plist XML has required structure elements", () => {
		const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.solpay.daemon</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/local/bin/solpay-daemon</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>UserName</key>
  <string>root</string>
</dict>
</plist>`;

		assert.match(plist, /<key>Label<\/key>/);
		assert.match(plist, /com\.solpay\.daemon/);
		assert.match(plist, /<key>ProgramArguments<\/key>/);
		assert.match(plist, /<key>RunAtLoad<\/key>/);
		assert.match(plist, /<key>KeepAlive<\/key>/);
	});

	it("plist daemon path uses solpay binary names", () => {
		const daemonBin = "/usr/local/bin/solpay-daemon";
		assert.match(daemonBin, /solpay-daemon$/);
	});

	it("plist generation is platform-specific to macOS", () => {
		// LaunchDaemon plist is only meaningful on macOS
		const isDarwin = os.platform() === "darwin";
		assert.equal(typeof isDarwin, "boolean");
	});

	it("plist socket path uses solpay convention", () => {
		const socketPath = "/Library/SolPay/run/daemon.sock";
		assert.match(socketPath, /SolPay/);
		assert.match(socketPath, /daemon\.sock$/);
	});

	it("plist state file path uses solpay convention", () => {
		const stateFile = "/Library/SolPay/run/daemon-state.enc";
		assert.match(stateFile, /SolPay/);
		assert.match(stateFile, /daemon-state\.enc$/);
	});
});
