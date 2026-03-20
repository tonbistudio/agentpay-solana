import { type SolpayConfig } from "../../packages/config/src/config.js";

/** Context provided to CLI plugins. */
export interface CliPluginContext {
	config: SolpayConfig;
	walletPubkey: string | null;
	cluster: string;
	rpcUrl: string;
}

/** Plugin interface for extending the solpay CLI. */
export interface CliPlugin {
	name: string;
	description: string;
	/** Called when the plugin is loaded. Register commands here. */
	register(ctx: CliPluginContext): void;
}
