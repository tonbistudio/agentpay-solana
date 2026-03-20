import { type Command } from "commander";
import { loadConfig, saveConfig } from "../../packages/config/src/config.js";
import { BUILTIN_CLUSTERS } from "../../packages/config/src/builtins.js";

export function registerConfigCommands(program: Command): void {
	const config = program.command("config").description("Manage configuration");

	config
		.command("show")
		.description("Show current configuration")
		.action(() => {
			const cfg = loadConfig();
			console.log(JSON.stringify(cfg, null, 2));
		});

	config
		.command("set")
		.description("Set a configuration value")
		.argument("<key>", "Config key (rpc-url, cluster)")
		.argument("<value>", "Config value")
		.action((key: string, value: string) => {
			const cfg = loadConfig();

			switch (key) {
				case "rpc-url":
					cfg.rpcUrl = value;
					break;
				case "cluster": {
					const cluster = BUILTIN_CLUSTERS.find((c) => c.key === value);
					if (!cluster) {
						console.error(`Unknown cluster: ${value}. Available: ${BUILTIN_CLUSTERS.map((c) => c.key).join(", ")}`);
						process.exit(1);
					}
					cfg.cluster = cluster.key;
					cfg.rpcUrl = cluster.rpcUrl;
					break;
				}
				default:
					console.error(`Unknown config key: ${key}`);
					process.exit(1);
			}

			saveConfig(cfg);
			console.log(`Set ${key} = ${value}`);
		});
}
