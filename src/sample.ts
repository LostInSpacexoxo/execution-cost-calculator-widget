import {
	type Query,
	type Snapshot,
	marketFor,
	supported,
	symbolFor,
	normalize,
	exchanges,
} from "./core.js";

// Entirely synthetic, deterministic L2, limited to a small set of demo pairs.
export function sample(q: Query): Snapshot {
	const data: Snapshot = {
		symbol: q.symbol,
		market: q.market,
		sample: true,
		timestamp: "2026-01-01T12:00:00Z",
		books: [],
		errors: {},
	};
	const mid = new Map([
		["BTC/USDT", 96500],
		["ETH/USDT", 3200],
		["SOL/USDT", 145],
	]).get(q.symbol);
	if (!mid)
		throw Error(
			"Demo pairs: BTC/USDT, ETH/USDT or SOL/USDT. Connect a snapshot API for other symbols.",
		);
	for (const exchange of q.exchanges) {
		const market = marketFor(exchange, q.market);
		if (!supported(exchange, market)) continue;
		const i = exchanges.indexOf(exchange);
		const tick = [1.6, 2.4, 0.8, 1.1, 1.4, 3.8, 0.32, 0.6, 0.95, 1.9][i] ?? 1;
		const center = mid * (1 + (i - 5) / 20000);
		const side = (sign: number) =>
			Array.from({ length: 12 }, (_, level) => [
				Number(
					(center * (1 + (sign * tick * (level + 0.5)) / 10000)).toFixed(4),
				),
				(2500 + ((i * 733) % 2800) + level * 800) / mid,
			]);
		data.books.push(
			normalize({
				exchange,
				market,
				symbol: symbolFor(exchange, q.symbol),
				asks: side(1),
				bids: side(-1),
			}),
		);
	}
	return data;
}
