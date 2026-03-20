import type { CliPlugin, CliPluginContext } from "./types.js";

const plugins: CliPlugin[] = [];

export function registerPlugin(plugin: CliPlugin): void {
	plugins.push(plugin);
}

export function loadPlugins(ctx: CliPluginContext): void {
	for (const plugin of plugins) {
		plugin.register(ctx);
	}
}

export type { CliPlugin, CliPluginContext };
