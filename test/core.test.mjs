import test from "node:test";
import assert from "node:assert/strict";
import {
	calculate,
	compare,
	normalize,
	format,
	query,
	order,
	fees,
} from "../dist/core.js";
const raw = {
	exchange: "bybit",
	market: "spot",
	symbol: "BTC/USDT",
	bids: [
		[97, 2],
		[99, 1],
	],
	asks: [
		["103", "1"],
		[101, 1],
	],
};
const book = normalize(raw);
const buy = order({ size: 2, unit: "base" });
test("base sweep sorts L2 and decomposes cost without double counting", () => {
	const r = calculate(book, buy);
	assert.equal(r.average, 102);
	assert.equal(r.spread, 2);
	assert.equal(r.slippage, 2);
	assert.equal(r.slippageBps, 100);
	assert.equal(r.fees, 0.204);
	assert.equal(r.cost, 4.204);
	assert.equal(r.bps, 210.2);
	assert.equal(r.unfilled, 0);
});
test("sell targets gross quote and takes a fractional level", () => {
	const r = calculate(
		book,
		order({ side: "sell", size: 147.5, mode: "maker", rates: { bybit: -1 } }),
	);
	assert.equal(r.filled, 1.5);
	assert.equal(r.average, 147.5 / 1.5);
	assert.equal(r.spread, 1.5);
	assert.equal(r.slippage, 1);
	assert.equal(r.fees, -0.01475);
});
test("insufficient depth is never ranked above complete fills", () => {
	const rows = compare(
		[book, { ...book, exchange: "binance", asks: [[104, 5]] }],
		order({ size: 304 }),
	);
	assert.equal(rows[0].exchange, "binance");
	assert.equal(rows[1].unfilled, 100);
	assert.equal(rows[1].complete, false);
	assert.equal(calculate(book, { ...buy, size: 3 }).unfilled, 1);
});
test("round trip reverses base, charges both legs and holds entry once", () => {
	const r = calculate(book, {
		...buy,
		roundTrip: true,
		hours: 12,
		dailyBps: 10,
	});
	assert.equal(r.turnover, 400);
	assert.equal(r.holding, 0.102);
	assert.equal(r.fees, 0.4);
	assert.equal(r.cost, 8.502);
	assert.equal(
		calculate({ ...book, bids: [[99, 0.5]] }, { ...buy, roundTrip: true })
			.exitUnfilled,
		1.5,
	);
});
test("builder is optional, specific to Hyperliquid, and includes exit", () => {
	const hl = {
		...book,
		market: "perp",
		exchange: "hyperliquid",
		symbol: "BTC/USDC",
	};
	assert.equal(calculate(hl, buy).builder, 0);
	assert.equal(calculate(book, { ...buy, builder: true }).builder, 0);
	assert.equal(
		calculate(hl, { ...buy, builder: true, roundTrip: true }).builder,
		0.4,
	);
	assert.equal(
		calculate(hl, { ...buy, tiers: { hyperliquid: 1 }, mode: "maker" }).rate,
		1.2,
	);
});
test("rejects invalid depth, sizes, parameters and unknown exchanges", () => {
	for (const asks of [
		[],
		[[99, 1]],
		[[101, 0]],
		[[102, -1]],
		[[101, Infinity]],
		[[true, 1]],
		[[200, "bad"]],
	])
		assert.throws(() => normalize({ ...raw, asks }));
	for (const size of [0, -1, "", NaN, Infinity])
		assert.throws(() => order({ size }));
	for (const arg of [
		{ side: "long" },
		{ unit: "usd" },
		{ hours: -1 },
		{ mode: "market" },
		{ rates: { bybit: Infinity } },
		{ tiers: { gateio: 12 } },
	])
		assert.throws(() => order({ ...buy, ...arg }));
	for (const arg of [
		{ symbol: "x" },
		{ market: "future" },
		{ exchanges: "none" },
		{ exchanges: [] },
	])
		assert.throws(() => query(arg));
	assert.deepEqual(query({ exchanges: "okx,okx" }).exchanges, ["okx"]);
});
test("rates have sources and formatting handles tiny amounts", () => {
	for (const id of query().exchanges)
		assert.match(
			fees(id, id === "hyperliquid" ? "perp" : "spot").source,
			/^https:/,
		);
	assert.equal(format(10000.145), "10,000.15");
	assert.equal(format(0.000001, 8), "0.000001");
	assert.equal(format(NaN), "—");
});
