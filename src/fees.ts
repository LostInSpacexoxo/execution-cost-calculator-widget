export const names = {
	gateio: "Gate.io",
	kucoin: "KuCoin",
	coinbase: "Coinbase",
	hyperliquid: "Hyperliquid",
	kraken: "Kraken",
	htx: "HTX",
	binance: "Binance",
	bybit: "Bybit",
	okx: "OKX",
	bitget: "Bitget",
};
export type Exchange = keyof typeof names;
export type Market = "spot" | "perp";

// Basis points. Presets intentionally cover just two levels per schedule.
function schedule(
	source: string,
	base: [number, number],
	next: [number, number],
	labels: [string, string] = ["VIP 0", "VIP 1"],
	example = false,
) {
	return {
		source,
		example,
		tiers: [
			{ label: labels[0], maker: base[0], taker: base[1] },
			{ label: labels[1], maker: next[0], taker: next[1] },
		] as const,
	};
}
const bitget = "https://www.bitget.com/uk/support/articles/12560603901810";
const bybit =
	"https://www.bybit.com/en/help-center/article/Trading-Fee-Structure";
const spot = {
	gateio: schedule(
		"https://www.gate.com/en-eu/fee",
		[10, 10],
		[9.9, 9.9],
		["EU VIP 0", "EU VIP 1"],
	),
	kucoin: schedule(
		"https://www.kucoin.com/support/48142946141635",
		[10, 10],
		[9.5, 10],
		["A · VIP 0", "A · VIP 1"],
	),
	coinbase: schedule(
		"https://help.coinbase.com/en/exchange/trading-and-funding/exchange-fees",
		[40, 60],
		[25, 40],
		["$0–10k", "$10–50k"],
	),
	kraken: schedule(
		"https://www.kraken.com/pro/fees",
		[40, 80],
		[30, 60],
		["Tier 1", "Tier 2"],
	),
	htx: schedule(
		"https://www.htx.com/fee/",
		[20, 20],
		[20, 20],
		["Example", "VIP · edit"],
		true,
	),
	binance: schedule(
		"https://www.binance.com/en/fee/trading",
		[10, 10],
		[9, 10],
	),
	bybit: schedule(bybit, [10, 10], [6.75, 8]),
	okx: schedule(
		"https://www.okx.com/en-gb/help/advance-notice-spot-and-futures-trading-fee-adjustment",
		[8, 10],
		[6.75, 8],
	),
	bitget: schedule(bitget, [10, 10], [8, 8]),
};
const perp = {
	hyperliquid: schedule(
		"https://hyperliquid.gitbook.io/hyperliquid-docs/trading/fees",
		[1.5, 4.5],
		[1.2, 4],
		["Tier 0", "Tier 1"],
	),
	bybit: schedule(bybit, [2, 5.5], [1.8, 4]),
	bitget: schedule(bitget, [2, 6], [1.9, 6]),
	binance: schedule(
		"https://www.binance.com/en/fee/futureFee",
		[2, 5],
		[2, 5],
		["Example", "VIP · edit"],
		true,
	),
};
export function supported(exchange: Exchange, market: Market) {
	return Object.hasOwn(market === "spot" ? spot : perp, exchange);
}
export function fees(exchange: Exchange, market: Market) {
	const schedules: Partial<Record<Exchange, ReturnType<typeof schedule>>> =
		market === "spot" ? spot : perp;
	const preset = schedules[exchange];
	if (!preset) throw Error("Unsupported market");
	return preset;
}
