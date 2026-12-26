import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { loopback, checkPage } from "../scripts/page.mjs";

const book = { asks: [[101, 2]], bids: [[99, 1]] };
const js = await readFile(
	new URL("../dist/widget.js", import.meta.url),
	"utf8",
);
function widget(attributes = "", fetch) {
	const dom = new JSDOM(
		`<body><script data-embed ${attributes}>${js}</script></body>`,
		{
			url: "http://localhost",
			runScripts: "dangerously",
			beforeParse(w) {
				w.fetch = fetch;
			},
		},
	);
	const el = dom.window.document.querySelector("execution-cost-calculator");
	const root = el.shadowRoot;
	const get = (id) => root.getElementById(id);
	function edit(id, value, type = "input") {
		get(id).value = value;
		get(id).dispatchEvent(new dom.window.Event(type));
	}
	return { get, edit, root, el };
}
test("script embed, isolated styling, drilldown, order controls, fee tiers, themes and partial depth", () => {
	const { root, el, get, edit } = widget(
		'data-theme="dark" data-exchanges="hyperliquid,bybit"',
	);
	assert.equal(el.children.length, 0);
	assert.match(get("status").textContent, /Synthetic snapshot2026-01-01/);
	assert.equal(root.querySelectorAll("tbody tr").length, 2);
	const best = () => root.querySelector("tbody tr").dataset.id;
	assert.equal(best(), "hyperliquid");
	get("theme").click();
	assert.equal(el.dataset.theme, "light");
	get("edit").click();
	get("builder").click();
	assert.equal(best(), "bybit");
	edit("tier-bybit", "1", "change");
	assert.equal(get("rate-bybit").value, "8");
	get("maker").click();
	assert.equal(get("rate-bybit").value, "6.75");
	edit("rate-bybit", "-4");
	assert.match(root.querySelector("aside").textContent, /credits/);
	get("sell").click();
	get("trip").click();
	edit("daily", "5");
	edit("hours", "24");
	assert.match(root.querySelector("aside").textContent, /Exit average/);
	root.querySelector("tr[data-id=hyperliquid] button").click();
	assert.match(root.querySelector("aside").textContent, /Hyperliquid/);
	get("on-hyperliquid").click();
	assert.equal(root.querySelectorAll("tbody tr").length, 1);
	edit("size", "999999");
	assert.match(get("results").textContent, /Partial fill/);
	assert.equal(root.querySelector(".badge"), null);
	edit("size", "0");
	assert.match(get("message").textContent, /positive/);
	get("reset").click();
	edit("market", "spot", "change");
	assert.equal(root.querySelectorAll("tbody tr").length, 1);
	edit("symbol", "bad", "change");
	assert.equal(get("results").textContent, "");
});
test("static snapshots require matching symbols, timestamps and valid depth, omit credentials, never fall back silently", async () => {
	const data = {
		symbol: "BTC/USDT",
		timestamp: "2024-01-01T10:00:00Z",
		books: [{ ...book, exchange: "bybit", market: "spot", symbol: "BTC/USDT" }],
	};
	let init;
	const { root, get } = widget(
		'data-snapshot-url="/books.json"',
		async (_, options) => {
			init = options;
			return Response.json(data);
		},
	);
	await new Promise((resolve) => setImmediate(resolve));
	assert.equal(init.credentials, "omit");
	assert.match(get("status").textContent, /Book snapshot2024/);
	assert.equal(root.querySelectorAll("tbody tr").length, 1);
	for (const invalid of [
		{ symbol: "SOL/USDT" },
		{ timestamp: "" },
		{ books: [{ ...data.books[0], asks: [] }] },
	]) {
		const copy = { ...data };
		Object.assign(data, invalid);
		get("refresh").click();
		await new Promise((resolve) => setImmediate(resolve));
		assert.match(get("message").textContent, /unavailable/);
		assert.equal(get("results").textContent, "");
		Object.assign(data, copy);
	}
});
test("served iframe runs against the public API, invalid inputs never reach SDK", async (t) => {
	const { server, origin } = await loopback();
	t.after(() => server.close());
	const native = globalThis.fetch;
	let calls = 0;
	t.mock.method(globalThis, "fetch", async (url, init) => {
		if (String(url).startsWith(origin)) return native(url, init);
		calls++;
		return Response.json(book);
	});
	for (const [path, status] of [
		["/missing", 404],
		["/api/snapshot?unknown=1", 400],
		["/api/snapshot?symbol=x", 400],
		["/api/calc?size=-1", 400],
		["/api/calc?size=1&builder=maybe", 400],
	]) {
		assert.equal((await fetch(origin + path)).status, status);
	}
	assert.equal(
		(await fetch(`${origin}/api/snapshot`, { method: "POST" })).status,
		400,
	);
	assert.equal(calls, 0);
	const page = await checkPage(`${origin}/?exchanges=binance`);
	assert.equal(page.rows, 1);
	assert.equal(page.snapshot.books[0].exchange, "binance");
	assert.equal(calls, 1);
	const calc = await (
		await fetch(
			`${origin}/api/calc?exchanges=binance&side=sell&size=1&unit=base`,
		)
	).json();
	assert.equal(calc.rows[0].average, 99);
	const sample = await checkPage(`${origin}/?sample=1`);
	assert.equal(sample.rows, 10);
	assert.equal(calls, 2);
});
const preload = `data:text/javascript,${encodeURIComponent(`globalThis.fetch=async()=>Response.json(${JSON.stringify(book)})`)}`;
const cli = (...args) =>
	spawnSync(process.execPath, ["--import", preload, "dist/cli.js", ...args], {
		encoding: "utf8",
	});
test("CLI snapshot, calculation and offline discovery", () => {
	assert.match(cli("--help").stdout, /snapshot/);
	assert.equal(cli("exchanges").stdout.trim().split("\n").length, 10);
	const flags = ["--symbol", "BTC/USDT", "--exchanges", "binance"];
	assert.equal(JSON.parse(cli("snapshot", ...flags).stdout).books.length, 1);
	const calc = ["calc", ...flags, "--notional-usd", "101", "--side", "buy"];
	assert.equal(
		JSON.parse(cli(...calc, "--format", "json").stdout).rows[0].average,
		101,
	);
	assert.match(cli(...calc).stdout, /101.00/);
	for (const args of [
		["calc", ...flags],
		["snapshot", ...flags, "--format", "xml"],
		["serve", "--port", "0"],
		["unknown"],
		["calc", "--unexpected"],
	])
		assert.equal(cli(...args).status, 1);
});
