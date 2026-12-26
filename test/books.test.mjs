import test from "node:test";
import assert from "node:assert/strict";
import { snapshot, exchanges, compare } from "../dist/index.js";

const bids = [["99", "2", 1]],
	asks = [["101", "1", 3]];
const raw = { bids, asks };
const fixtures = {
	"/api/v4/spot/order_book": raw,
	"/api/v1/market/orderbook/level2_100": { code: "200000", data: raw },
	"/products/BTC-USD/book": raw,
	"/0/public/Depth": { error: [], result: { XBTUSDT: raw } },
	"/market/depth": { status: "ok", tick: raw },
	"/api/v3/depth": raw,
	"/fapi/v1/depth": raw,
	"/v5/market/orderbook": { retCode: 0, result: { a: asks, b: bids } },
	"/api/v5/market/books": { code: "0", msg: "", data: [raw] },
	"/api/v2/spot/market/orderbook": { code: "00000", data: raw },
	"/api/v2/mix/market/merge-depth": { code: "00000", data: raw },
	allPerpMetas: [{ universe: [{ name: "BTC", szDecimals: 5 }] }],
	spotMeta: { universe: [], tokens: [] },
	perpDexs: [null],
	l2Book: {
		coin: "BTC",
		levels: [[{ px: "99", sz: "2" }], [{ px: "101", sz: "1" }]],
	},
};
test("real SDKs make only public requests and parse their native books", async (t) => {
	const mock = t.mock.method(globalThis, "fetch", async (url, init) => {
		const key = init.body ? JSON.parse(init.body).type : new URL(url).pathname;
		return Response.json(fixtures[key]);
	});
	const result = await snapshot();
	assert.deepEqual(result.errors, {});
	assert.deepEqual(
		result.books.map((x) => x.exchange),
		exchanges,
	);
	for (const row of compare(result.books, { size: 101 }))
		assert.equal(row.average, 101);
	assert.equal(result.books[2].symbol, "BTC/USD");
	assert.equal(result.books[3].symbol, "BTC/USDC");
	const perp = await snapshot({ market: "perp" });
	assert.equal(perp.books.length, 4);
	assert.match(perp.errors.coinbase, /Unsupported/);
	const requests = mock.mock.calls.map((c) => c.arguments);
	for (const [url, init] of requests) {
		assert.doesNotMatch(
			JSON.stringify(init.headers),
			/api-key|authorization|signature/i,
		);
		if (init.method === "POST") assert.equal(new URL(url).pathname, "/info");
		else assert.equal(init.method, "GET");
	}
	assert.ok(
		requests.some(
			([, init]) => init.body && JSON.parse(init.body).coin === "BTC",
		),
	);
	for (const field of [
		"BTC_USDT",
		"BTC-USDT",
		"XBTUSDT",
		"btcusdt",
		"category=linear",
		"USDT-FUTURES",
	])
		assert.ok(
			requests.some(([url]) => url.includes(field)),
			field,
		);
});
test("failures are isolated and errors sanitized", async (t) => {
	t.mock.method(globalThis, "fetch", async (url) => {
		if (url.includes("binance")) return Response.json(raw);
		throw Error("private upstream diagnostics");
	});
	const data = await snapshot({ exchanges: "binance,okx" });
	assert.equal(data.books.length, 1);
	assert.deepEqual(data.errors, { okx: "Public book unavailable" });
});
test("all ten venue results reach the served widget in one offline refresh", async (t) => {
	const { loopback, checkPage } = await import("../scripts/page.mjs");
	const { server, origin } = await loopback();
	t.after(() => server.close());
	const native = globalThis.fetch;
	t.mock.method(globalThis, "fetch", async (url, init) => {
		if (String(url).startsWith(origin)) return native(url, init);
		const key = init.body ? JSON.parse(init.body).type : new URL(url).pathname;
		return Response.json(fixtures[key]);
	});
	const page = await checkPage(origin);
	assert.equal(page.rows, 10);
	assert.deepEqual(page.snapshot.errors, {});
	assert.match(page.status, /Book snapshot/);
});
