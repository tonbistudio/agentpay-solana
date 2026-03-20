import { Command } from "commander";
import { registerAdminCommands } from "./lib/admin-setup.js";
import { registerWalletCommand } from "./lib/wallet.js";
import { registerBalanceCommand } from "./lib/balance.js";
import { registerTransferCommands } from "./lib/transfer.js";
import { registerConfigCommands } from "./lib/config-mutation.js";
import { registerStatusCommand, registerRepairCommand } from "./lib/status-repair-cli.js";
import { registerBitrefillCommands } from "./lib/bitrefill-cli.js";

const program = new Command();

program
	.name("solpay")
	.version("0.1.0")
	.description("AgentPay Solana SDK — self-custodial, policy-aware wallet operations for AI agents");

registerAdminCommands(program);
registerWalletCommand(program);
registerBalanceCommand(program);
registerTransferCommands(program);
registerConfigCommands(program);
registerStatusCommand(program);
registerRepairCommand(program);
registerBitrefillCommands(program);

program.parse();
