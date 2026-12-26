import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { query, snapshot, order, compare, type Order } from "./index.js";

const assets = new Map([
	["/", "index.html"],
	["/index.html", "index.html"],
	["/widget.js", "widget.js"],
]);
const fields = ["symbol", "exchanges", "market"];
export function createApp() {
	return createServer(async (req, res) => {
		res.setHeader("Cache-Control", "no-store");
		res.setHeader("X-Content-Type-Options", "nosniff");
		function json(status: number, value: unknown) {
			res.writeHead(status, { "Content-Type": "application/json" });
			res.end(JSON.stringify(value));
		}
		if (
			req.method !== "GET" ||
			req.headers.authorization ||
			req.headers["x-api-key"]
		)
			return json(400, { error: "Only public GET requests supported" });
		try {
			const { pathname, searchParams } = new URL(
				req.url ?? "/",
				"http://localhost",
			);
			const asset = assets.get(pathname);
			if (asset) {
				const js = asset.endsWith(".js");
				if (
					[...searchParams.keys()].some(
						(k) =>
							js ||
							![
								...fields,
								"theme",
								"size",
								"unit",
								"side",
								"mode",
								"sample",
								"builder",
								"roundTrip",
								"hours",
								"dailyBps",
							].includes(k),
					)
				)
					return json(400, { error: "Unknown setting" });
				const file = await readFile(new URL(asset, import.meta.url), "utf8");
				res.writeHead(200, {
					"Content-Type": js ? "text/javascript" : "text/html; charset=utf-8",
				});
				res.end(
					js || searchParams.get("sample") === "1"
						? file
						: file.replace("data-embed", 'data-embed data-api="/api/snapshot"'),
				);
				return;
			}
			const calc = pathname === "/api/calc";
			if (!calc && pathname !== "/api/snapshot")
				return json(404, { error: "Unknown endpoint" });
			res.setHeader("Access-Control-Allow-Origin", "*");
			const allowed = calc
				? [
						...fields,
						"size",
						"unit",
						"side",
						"mode",
						"builder",
						"roundTrip",
						"hours",
						"dailyBps",
					]
				: fields;
			if ([...searchParams.keys()].some((k) => !allowed.includes(k)))
				return json(400, { error: "Unknown parameter" });
			const args = Object.fromEntries(searchParams);
			const q = query(args);
			const options = calc ? parseOrder(args) : undefined;
			const data = await snapshot(q);
			const result = options
				? { ...data, rows: compare(data.books, options) }
				: data;
			json(data.books.length ? 200 : 502, result);
		} catch {
			json(400, { error: "Invalid request" });
		}
	});
}

export function parseOrder(args: Record<string, string | undefined>) {
	for (const flag of [args.roundTrip, args.builder])
		if (flag !== undefined && !["true", "false"].includes(flag))
			throw Error("Invalid flag");
	return order({
		size: Number(args.size),
		side: args.side as Order["side"],
		unit: args.unit as Order["unit"],
		mode: args.mode as Order["mode"],
		hours: Number(args.hours ?? 0),
		dailyBps: Number(args.dailyBps ?? 0),
		roundTrip: args.roundTrip === "true",
		builder: args.builder === "true",
	});
}
