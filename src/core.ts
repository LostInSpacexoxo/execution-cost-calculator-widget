import { fees, names, type Exchange, type Market } from "./fees.js";
export * from "./fees.js";

export const exchanges = Object.keys(names) as Exchange[];
export interface Query {
	symbol: string;
	market: Market | "auto";
	exchanges: Exchange[];
}
export type Selection = {
	symbol?: string;
	market?: string;
	exchanges?: string | string[];
};
export function query(input: Selection = {}): Query {
	const symbol = (input.symbol ?? "BTC/USDT").toUpperCase();
	const market = input.market ?? "auto";
	const ids = input.exchanges ?? "all";
	const selected =
		ids === "all" ? exchanges : typeof ids === "string" ? ids.split(",") : ids;
	if (!/^[A-Z0-9]{1,16}\/[A-Z0-9]{2,12}$/.test(symbol))
		throw Error("Use a BASE/QUOTE symbol");
	if (market !== "spot" && market !== "perp" && market !== "auto")
		throw Error("Choose auto, spot or perp");
	if (
		!Array.isArray(selected) ||
		!selected.length ||
		selected.some((id) => !exchanges.includes(id as Exchange))
	)
		throw Error("Select valid exchanges");
	return { symbol, market, exchanges: [...new Set(selected)] as Exchange[] };
}
export function marketFor(id: Exchange, market: Query["market"]): Market {
	return market === "auto" ? (id === "hyperliquid" ? "perp" : "spot") : market;
}
export function symbolFor(id: Exchange, symbol: string) {
	const [base, quote] = symbol.split("/");
	if (["USD", "USDT", "USDC"].includes(quote ?? "")) {
		if (id === "hyperliquid") return `${base}/USDC`;
		if (id === "coinbase") return `${base}/USD`;
	}
	return symbol;
}
type PerVenue = Partial<Record<Exchange, number>>;
export interface Order {
	size: number;
	unit: "quote" | "base";
	side: "buy" | "sell";
	mode: "maker" | "taker";
	tiers: PerVenue;
	rates: PerVenue;
	roundTrip: boolean;
	builder: boolean;
	hours: number;
	dailyBps: number;
}
function bounded(x: number, min: number, max: number, name: string) {
	if (!Number.isFinite(x) || x < min || x > max) throw Error(`Invalid ${name}`);
	return x;
}
export function order(input: Partial<Order>): Order {
	const {
		size,
		side = "buy",
		unit = "quote",
		mode = "taker",
		tiers = {},
		rates = {},
		roundTrip = false,
		builder = false,
		hours = 0,
		dailyBps = 0,
	} = input;
	if (typeof size !== "number" || !Number.isFinite(size) || size <= 0)
		throw Error("Enter a positive size");
	if (
		!["buy", "sell"].includes(side) ||
		!["quote", "base"].includes(unit) ||
		!["maker", "taker"].includes(mode) ||
		typeof builder !== "boolean" ||
		typeof roundTrip !== "boolean"
	)
		throw Error("Invalid order options");
	for (const [key, value] of Object.entries(tiers)) {
		if (!exchanges.includes(key as Exchange) || ![0, 1].includes(value))
			throw Error("Invalid fee tier");
	}
	for (const [key, value] of Object.entries(rates)) {
		if (!exchanges.includes(key as Exchange)) throw Error("Unknown fee venue");
		bounded(value, -10000, 10000, "fee rate");
	}
	bounded(hours, 0, Number.MAX_SAFE_INTEGER, "hours");
	bounded(dailyBps, -10000, 10000, "holding rate");
	return {
		size,
		side,
		unit,
		mode,
		tiers,
		rates,
		roundTrip,
		builder,
		hours,
		dailyBps,
	};
}
export type Level = [number, number];
export interface Book {
	exchange: Exchange;
	symbol: string;
	market: Market;
	bids: Level[];
	asks: Level[];
}
export interface Snapshot {
	symbol: string;
	market: Query["market"];
	timestamp: string;
	books: Book[];
	errors: Partial<Record<Exchange, string>>;
	sample?: boolean;
}
function positive(value: unknown) {
	const n =
		typeof value === "string" && /^\d*\.?\d+(e[+-]?\d+)?$/i.test(value)
			? Number(value)
			: value;
	if (typeof n !== "number" || !Number.isFinite(n) || n <= 0)
		throw Error("Invalid price or size");
	return n;
}
function touchPrice(depth: Level[]) {
	const first = depth[0];
	if (!first) throw Error("Missing depth");
	return first[0];
}
function levels(raw: unknown, sign: number): Level[] {
	if (!Array.isArray(raw) || !raw.length) throw Error("Missing depth");
	return raw
		.map((pair): Level => {
			if (!Array.isArray(pair)) throw Error("Invalid level");
			return [positive(pair[0]), positive(pair[1])];
		})
		.sort((a, b) => sign * (a[0] - b[0]));
}
export function normalize(
	raw: Omit<Book, "bids" | "asks"> & { bids: unknown; asks: unknown },
): Book {
	const { exchange, market } = raw;
	if (typeof raw.symbol !== "string") throw Error("Missing symbol");
	if (!exchanges.includes(exchange) || !["spot", "perp"].includes(market))
		throw Error("Invalid book");
	const { symbol } = query({ symbol: raw.symbol });
	const bids = levels(raw.bids, -1),
		asks = levels(raw.asks, 1);
	if (touchPrice(bids) >= touchPrice(asks))
		throw Error("Locked or crossed book");
	return { exchange, symbol, market, bids, asks };
}
function walk(depth: Level[], size: number, unit: Order["unit"]) {
	const touch = touchPrice(depth);
	let filled = 0,
		quote = 0,
		unfilled = size,
		slippage = 0;
	for (const [price, available] of depth) {
		const perUnit = unit === "quote" ? price : 1;
		const take = Math.min(unfilled / perUnit, available);
		filled += take;
		quote += take * price;
		slippage += take * Math.abs(price - touch);
		unfilled -= take * perUnit;
		if (unfilled <= size * Number.EPSILON * 8) {
			unfilled = 0;
			break;
		}
	}
	return { average: quote / filled, filled, quote, slippage, unfilled };
}
export function calculate(raw: Book, input: Partial<Order>) {
	return estimate(normalize(raw), order(input));
}
function estimate(book: Book, o: Order) {
	const { exchange, symbol, market, bids, asks } = book;
	const mid = (touchPrice(asks) + touchPrice(bids)) / 2;
	const entry = walk(o.side === "buy" ? asks : bids, o.size, o.unit);
	const exit = o.roundTrip
		? walk(o.side === "buy" ? bids : asks, entry.filled, "base")
		: undefined;
	const benchmark = entry.filled * mid;
	const turnover = entry.quote + (exit?.quote ?? 0);
	const spread =
		((touchPrice(asks) - touchPrice(bids)) / 2) *
		(entry.filled + (exit?.filled ?? 0));
	const slippage = entry.slippage + (exit?.slippage ?? 0);
	const tier = o.tiers[exchange] ?? 0;
	const schedule = fees(exchange, market);
	const rate =
		o.rates[exchange] ?? (schedule.tiers[tier] ?? schedule.tiers[0])[o.mode];
	const trading = (turnover * rate) / 10000;
	const builder =
		exchange === "hyperliquid" && o.builder ? turnover * 0.001 : 0;
	const holding = (((entry.quote * o.dailyBps) / 10000) * o.hours) / 24;
	const cost = spread + slippage + trading + builder + holding;
	const exitUnfilled = exit?.unfilled ?? 0;
	const bps = (cost * 10000) / benchmark;
	if (
		![bps, entry.average, turnover, cost].every(Number.isFinite) ||
		!benchmark
	)
		throw Error("Order outside numeric range");
	return {
		exchange,
		symbol,
		market,
		mid,
		...entry,
		exitAverage: exit?.average,
		exitUnfilled,
		turnover,
		spread,
		slippage,
		spreadBps: (spread * 10000) / benchmark,
		slippageBps: (slippage * 10000) / benchmark,
		fees: trading,
		rate,
		tier,
		example: schedule.example && o.rates[exchange] === undefined,
		builder,
		holding,
		cost,
		bps,
		complete: !entry.unfilled && !exitUnfilled,
	};
}
export function compare(books: Book[], input: Partial<Order>) {
	const options = order(input);
	return books
		.map((book) => estimate(normalize(book), options))
		.sort((a, b) => Number(b.complete) - Number(a.complete) || a.bps - b.bps);
}
export function format(value: number, digits = 2) {
	if (!Number.isFinite(value)) return "—";
	return value !== 0 && Math.abs(value) < 10 ** -digits
		? value.toExponential(2)
		: value.toLocaleString("en-US", {
				maximumFractionDigits: digits,
				minimumFractionDigits: Math.min(2, digits),
			});
}
