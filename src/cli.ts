#!/usr/bin/env node
import { parseArgs } from "node:util";
import { compare, format, names, query, snapshot } from "./index.js";
import { createApp, parseOrder } from "./server.js";

const help = `execution-cost-calculator-widget 0.1.0

  exchanges
  snapshot --symbol BTC/USDT [--exchanges all] [--format json]
  calc --symbol BTC/USDT --side buy --notional-usd 10000 [--format table|json]
  serve [--port 8787]

Use --market auto|spot|perp and --exchanges id,id on snapshot or calc.
For calc: --base-size instead of --notional-usd, --mode maker|taker,
--round-trip, --hours N, --daily-bps N and --builder (Hyperliquid +0.1%).
Dollar quotes assumed at parity. Public data only. No trades.`;
async function main() {
	const [command, ...args] = process.argv.slice(2);
	if (!command || command === "--help" || args.includes("--help"))
		return console.log(help);
	if (command === "exchanges" && !args.length) {
		for (const [id, name] of Object.entries(names))
			console.log(id.padEnd(14) + name);
		return;
	}
	const calc = command === "calc";
	if (!calc && command !== "snapshot" && command !== "serve")
		throw Error("Unknown command");
	const keys =
		command === "serve"
			? ["port"]
			: [
					"symbol",
					"market",
					"exchanges",
					"format",
					...(calc
						? [
								"side",
								"mode",
								"notional-usd",
								"base-size",
								"hours",
								"daily-bps",
								"builder",
								"round-trip",
							]
						: []),
				];
	const options = Object.fromEntries(
		keys.map((key) => [
			key,
			{
				type: ["builder", "round-trip"].includes(key)
					? ("boolean" as const)
					: ("string" as const),
			},
		]),
	);
	let flags: Record<string, string>;
	try {
		flags = Object.fromEntries(
			Object.entries(parseArgs({ args, options }).values).map(([k, v]) => [
				k,
				String(v),
			]),
		);
	} catch {
		throw Error("Invalid arguments. See --help");
	}
	if (command === "serve") {
		const port = Number(flags.port ?? 8787);
		if (!Number.isInteger(port) || port < 1 || port > 65535)
			throw Error("Invalid port");
		const server = createApp();
		server.on("error", () => {
			console.error("Cannot start local server");
			process.exitCode = 1;
		});
		server.listen(port, "127.0.0.1", () =>
			console.log(`http://127.0.0.1:${port}/`),
		);
		return;
	}
	if (!flags.symbol) throw Error("Missing --symbol");
	const selection = query(flags);
	const output = flags.format ?? (calc ? "table" : "json");
	if (output !== "json" && (!calc || output !== "table"))
		throw Error("Invalid format");
	const base = flags["base-size"];
	if (calc && (base === undefined) === (flags["notional-usd"] === undefined))
		throw Error("Provide exactly one size");
	if (flags["notional-usd"] && !/\/(USD|USDC|USDT)$/.test(selection.symbol))
		throw Error("Use --base-size for non-dollar pairs");
	const input = calc
		? parseOrder({
				...flags,
				size: base ?? flags["notional-usd"],
				unit: base === undefined ? "quote" : "base",
				roundTrip: flags["round-trip"],
				dailyBps: flags["daily-bps"],
			})
		: undefined;
	const data = await snapshot(selection);
	const rows = input ? compare(data.books, input) : undefined;
	if (!data.books.length) process.exitCode = 1;
	if (output === "json")
		return console.log(
			JSON.stringify(
				rows
					? { timestamp: data.timestamp, input, rows, errors: data.errors }
					: data,
				null,
				2,
			),
		);
	console.log(`Snapshot ${data.timestamp} · * editable example fee`);
	console.table(
		rows?.map((r) => ({
			venue: names[r.exchange] + (r.example ? "*" : ""),
			market: r.market,
			symbol: r.symbol,
			average: format(r.average, 8),
			spread: format(r.spread),
			slippage: format(r.slippage),
			fees: format(r.fees),
			builder: format(r.builder),
			hold: format(r.holding),
			cost: format(r.cost),
			bps: format(r.bps),
			unfilled: r.unfilled,
			exitBase: r.exitUnfilled,
		})),
	);
	for (const [venue, error] of Object.entries(data.errors))
		console.error(venue, error);
}
main().catch((error) => {
	console.error(error.message);
	process.exitCode = 1;
});
