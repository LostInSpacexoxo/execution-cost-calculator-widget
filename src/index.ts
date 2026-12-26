import { RestClient as Gate } from "gateio-api";
import { SpotClient as KuCoin } from "kucoin-api";
import { CBExchangeClient as Coinbase } from "coinbase-api";
import { RestClient as Hyperliquid } from "@siebly/hyperliquid-api";
import { SpotClient as Kraken } from "@siebly/kraken-api";
import { SpotClient as HTX } from "@siebly/htx-api";
import { MainClient, USDMClient } from "binance";
import { RestClientV5 as Bybit } from "bybit-api";
import { RestClient as OKX } from "okx-api";
import { RestClientV2 as Bitget } from "bitget-api";
import {
	marketFor,
	symbolFor,
	normalize,
	query,
	supported,
	type Exchange,
	type Market,
	type Selection,
	type Snapshot,
} from "./core.js";
export * from "./core.js";

// The SDK constructs the full request, including attribution headers.
const transport = {
	customFetchFn: (url: string, init: RequestInit) =>
		fetch(url, { ...init, signal: AbortSignal.timeout(10000) }),
};
function first<T>(books: T[]) {
	if (!books[0]) throw Error("Empty book response");
	return books[0];
}
async function depth(
	id: Exchange,
	pair: string,
	market: Market,
): Promise<{ asks: unknown; bids: unknown }> {
	const symbol = pair.replace("/", ""),
		dashed = pair.replace("/", "-"),
		limit = 100;
	switch (id) {
		case "gateio":
			return new Gate(transport).getSpotOrderBook({
				currency_pair: pair.replace("/", "_"),
				limit,
			});
		case "kucoin":
			return (
				await new KuCoin(transport).getOrderBookLevel100({ symbol: dashed })
			).data;
		case "coinbase":
			return new Coinbase(transport).getProductBook({
				product_id: dashed,
				level: 2,
			});
		case "hyperliquid": {
			const coin = pair.slice(0, pair.indexOf("/"));
			const { levels } = await new Hyperliquid(transport).getOrderBook({
				coin,
			});
			const [bids, asks] = levels.map((rows) =>
				rows.map(({ px, sz }) => [px, sz]),
			);
			return { bids, asks };
		}
		case "kraken": {
			const data = await new Kraken(transport).getOrderBook({
				pair: symbol.replace(/^BTC/, "XBT"),
				count: limit,
			});
			return first(Object.values(data.result));
		}
		case "htx":
			return (
				await new HTX(transport).getMarketDepth({
					symbol: symbol.toLowerCase(),
					type: "step0",
				})
			).tick;
		case "binance":
			return market === "spot"
				? new MainClient(transport).getOrderBook({ symbol, limit })
				: new USDMClient(transport).getOrderBook({ symbol, limit });
		case "bybit": {
			const { result } = await new Bybit(transport).getOrderbook({
				category: market === "spot" ? "spot" : "linear",
				symbol,
				limit,
			});
			return { bids: result.b, asks: result.a };
		}
		case "okx":
			return first(
				await new OKX(transport).getOrderBook({ instId: dashed, sz: "100" }),
			);
		case "bitget": {
			const client = new Bitget(transport);
			return market === "spot"
				? (
						await client.getSpotOrderBookDepth({
							symbol,
							limit: "100",
							type: "step0",
						})
					).data
				: (
						await client.getFuturesMergeDepth({
							symbol,
							productType: "USDT-FUTURES",
							limit: "50",
							precision: "scale0",
						})
					).data;
		}
	}
}

export async function snapshot(selection: Selection = {}): Promise<Snapshot> {
	const q = query(selection);
	const result: Snapshot = {
		symbol: q.symbol,
		market: q.market,
		timestamp: new Date().toISOString(),
		books: [],
		errors: {},
	};
	const books = await Promise.all(
		q.exchanges.map(async (exchange) => {
			const market = marketFor(exchange, q.market),
				symbol = symbolFor(exchange, q.symbol);
			if (
				!supported(exchange, market) ||
				(market === "perp" &&
					!symbol.endsWith(exchange === "hyperliquid" ? "/USDC" : "/USDT"))
			) {
				result.errors[exchange] = "Unsupported market or quote";
				return;
			}
			try {
				const { bids, asks } = await depth(exchange, symbol, market);
				return normalize({ exchange, symbol, market, bids, asks });
			} catch {
				// SDK errors can include the entire request. Keep them out of API and CLI output.
				result.errors[exchange] = "Public book unavailable";
				return;
			}
		}),
	);
	for (const book of books) if (book) result.books.push(book);
	return result;
}
