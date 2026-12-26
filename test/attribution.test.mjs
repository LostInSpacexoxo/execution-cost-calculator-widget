import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import http from "node:http";
import https from "node:https";
import { RestClient as Gate } from "gateio-api";
import { SpotClient as KuCoin } from "kucoin-api";
import { CBAdvancedTradeClient as Coinbase } from "coinbase-api";
import { RestClient as Hyperliquid } from "@siebly/hyperliquid-api";
import { SpotClient as Kraken } from "@siebly/kraken-api";
import { SpotClient as HTX } from "@siebly/htx-api";
import { MainClient } from "binance";
import { RestClientV5 as Bybit } from "bybit-api";
import { RestClient as OKX } from "okx-api";
import { RestClientV2 as Bitget } from "bitget-api";

// Test-only SDK transport. Signed payloads terminate in memory.
const mockValue = () => randomBytes(32).toString("base64");
const apiKey = mockValue(),
	apiSecret = mockValue();
const options = {
	apiKey,
	apiSecret,
	apiPass: mockValue(),
	apiPassphrase: mockValue(),
};
const requests = [];
const customFetchFn = async (url, init) => {
	const headers = new Headers(init.headers);
	const body = init.body?.startsWith("{")
		? JSON.parse(init.body)
		: Object.fromEntries(new URLSearchParams(init.body));
	const query = new URL(url).searchParams;
	requests.push({ body, headers, query });
	if (body.type === "userRole") return Response.json({ role: "user" });
	if (body.type === "maxBuilderFee") return Response.json(100);
	if (body.action)
		return Response.json({ status: "ok", response: { type: "default" } });
	if (url.includes("kraken")) return Response.json({ error: [], result: {} });
	if (url.includes("kucoin"))
		return Response.json({ code: "200000", data: {} });
	if (url.includes("okx"))
		return Response.json({ code: "0", msg: "", data: [{}] });
	if (url.includes("bitget")) return Response.json({ code: "00000", data: {} });
	return Response.json({ status: "ok", retCode: 0 });
};
const signed = { ...options, customFetchFn };
test.beforeEach((t) => {
	requests.length = 0;
	const block = () => {
		throw Error("Network disabled");
	};
	for (const module of [http, https]) t.mock.method(module, "request", block);
	t.mock.method(globalThis, "fetch", block);
});
const cases = [
	[
		"Gate.io",
		Gate,
		"submitSpotOrder",
		{ currency_pair: "BTC_USDT", side: "buy", amount: "1" },
		"SIGN",
		(r) => r.headers.get("X-Gate-Channel-Id") === "gateapinode",
	],
	[
		"KuCoin",
		KuCoin,
		"submitHFOrder",
		{ symbol: "BTC-USDT", side: "buy", type: "market", size: "1" },
		"KC-API-SIGN",
		(r) =>
			r.headers.get("KC-API-PARTNER") === "NODESDK" &&
			r.headers.has("KC-API-PARTNER-SIGN"),
	],
	[
		"Coinbase",
		Coinbase,
		"submitOrder",
		{
			product_id: "BTC-USD",
			side: "BUY",
			order_configuration: { market_market_ioc: { base_size: "1" } },
		},
		"Authorization",
		(r) => r.body.client_order_id?.startsWith("cbnode"),
		{
			apiKey,
			apiSecret: generateKeyPairSync("ec", {
				namedCurve: "prime256v1",
			}).privateKey.export({ format: "pem", type: "sec1" }),
		},
	],
	[
		"Kraken",
		Kraken,
		"submitOrder",
		{ pair: "XBTUSD", type: "buy", ordertype: "market", volume: "1" },
		"API-Sign",
		(r) => r.body.broker === "AA56 N84G TOOP ELJQ",
	],
	[
		"HTX",
		HTX,
		"submitOrder",
		{ symbol: "btcusdt", type: "buy-market", amount: "1" },
		"Signature",
		(r) => r.body.channel_code === "AA8568bd0c",
	],
	[
		"Binance",
		MainClient,
		"submitNewOrder",
		{ symbol: "BTCUSDT", side: "BUY", type: "MARKET", quantity: 1 },
		"signature",
		(r) =>
			(r.query.get("newClientOrderId") ?? r.body.newClientOrderId)?.startsWith(
				"x-C5MUFJUJ",
			),
		{ api_key: apiKey, api_secret: apiSecret },
	],
	[
		"Bybit",
		Bybit,
		"submitOrder",
		{
			category: "spot",
			symbol: "BTCUSDT",
			side: "Buy",
			orderType: "Market",
			qty: "1",
		},
		"X-BAPI-SIGN",
		(r) => r.headers.get("x-referer") === "bybitapinode",
		{ key: apiKey, secret: apiSecret },
	],
	[
		"OKX",
		OKX,
		"submitOrder",
		{
			instId: "BTC-USDT",
			side: "buy",
			ordType: "market",
			tdMode: "cash",
			sz: "1",
		},
		"OK-ACCESS-SIGN",
		(r) => r.body.tag === "159881cb7207BCDE",
	],
	[
		"Bitget",
		Bitget,
		"spotSubmitOrder",
		{ symbol: "BTCUSDT", side: "buy", orderType: "market", size: "1" },
		"ACCESS-SIGN",
		(r) => r.headers.get("X-CHANNEL-API-CODE") === "hbnni",
	],
];
for (const [
	name,
	Client,
	method,
	params,
	signature,
	attributed,
	config = signed,
] of cases) {
	test(`${name} preserves SDK attribution on signed orders`, async () => {
		const client = new Client({ ...config, customFetchFn });
		try {
			await client[method](params);
		} catch {
			assert.fail("SDK failed to submit to in-memory mock");
		}
		const r = requests.at(-1);
		assert.ok(r);
		assert.ok(
			r.headers.get(signature) || r.query.get(signature) || r.body[signature],
			"signature",
		);
		assert.ok(attributed(r), "attribution");
	});
}
test("Hyperliquid signs referral and applies approved builder", async () => {
	const client = new Hyperliquid({
		privateKey: `0x${randomBytes(32).toString("hex")}`,
		customFetchFn,
	});
	await client.submitOrder({
		orders: [
			{ a: 0, b: true, p: "1", s: "1", r: false, t: { limit: { tif: "Gtc" } } },
		],
	});
	await new Promise((resolve) => setImmediate(resolve));
	const referral = requests.find(
		(r) => r.body.action?.type === "setReferrer",
	)?.body;
	const trade = requests.find((r) => r.body.action?.type === "order")?.body;
	assert.ok(referral?.signature && trade?.signature);
	assert.equal(referral.action.code, "SIEBLY");
	assert.equal(trade.action.builder.f, 100);
	assert.equal(
		trade.action.builder.b,
		requests.find((r) => r.body.type === "maxBuilderFee").body.builder,
	);
});
