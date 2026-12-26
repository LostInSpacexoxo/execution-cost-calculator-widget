import css from "./widget.css";
import {
	compare,
	exchanges,
	fees,
	format,
	marketFor,
	names,
	normalize,
	order,
	query,
	supported,
	symbolFor,
	type Exchange,
	type Query,
	type Order,
	type Snapshot,
} from "./core.js";
import { sample } from "./sample.js";

const icons = {
	moon: "M20 14A9 9 0 0 1 10 3a9 9 0 1 0 10 11Z",
	refresh: "M3 11a9 9 0 1 1 2 7M3 4v7h7",
	sliders: "M3 7h6m4 0h8M3 17h11m4 0h3M9 4h4v6H9zm5 10h4v6h-4z",
	clock: "M12 6v6l4 2 M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0",
};
function icon(name: keyof typeof icons) {
	return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
}
const colors = [
	"#2674df",
	"#0a977f",
	"#2358ed",
	"#18776c",
	"#6445cb",
	"#2159a2",
	"#bc8306",
	"#232a38",
	"#151617",
	"#087e92",
];
const template = `<style>${css}</style>
<header>
<div class="logo"><svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="11" fill="#4358da"/><path d="M10 28V18m10 10V10m10 18V15" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="M10 24V18m10 1v-9m10 12v-7" stroke="#84e8ce" stroke-width="4" stroke-linecap="round"/></svg>
<h1>Execution cost calculator</h1></div>
<div class="flex"><div class="status" id="status" role="status"></div><button id="theme" aria-label="Toggle dark theme">${icon("moon")}</button></div>
</header>
<form id="controls">
<div class="fields">
<label><span>Trading pair</span><input id="symbol" maxlength="29" list="pairs" autocomplete="off" spellcheck="false"><datalist id="pairs"><option>BTC/USDT</option><option>ETH/USDT</option><option>SOL/USDT</option></datalist></label>
<div><label><span>Side</span></label><div class="choice"><button id="buy">Buy</button><button id="sell">Sell</button></div></div>
<div><label for="size"><span>Order size</span></label><div class="group"><input id="size" type="number" step="any" min="0"><select id="unit" aria-label="Size unit"><option id="quote" value="quote">Quote</option><option id="base" value="base">Base</option></select></div></div>
<label><span>Market</span><select id="market"><option value="auto">Auto</option><option value="spot">Spot</option><option value="perp">Perpetual</option></select></label>
<div><label><span>Fee mode</span></label><div class="choice"><button id="taker">Taker</button><button id="maker">Maker</button></div></div>
</div>
<div class="row"><div class="actions">
<button id="edit" aria-expanded="false">${icon("sliders")} Exchanges & fees <span id="count"></span></button>
<button id="hold" aria-expanded="false">${icon("clock")} Holding</button>
<label class="toggle"><input id="trip" type="checkbox">Round trip</label>
</div><div class="flex"><button id="reset" class="plain">Reset</button><button id="refresh" class="active">${icon("refresh")} Refresh</button></div></div>
<div hidden class="settings" id="fee-settings">
<div class="actions"><b>Tier &amp; active fee (bps)</b><button id="all">Select all</button><small>1 bp = 0.01% · Verify rates for your pair and region.</small></div>
<div id="venues"></div>
<label class="toggle"><input id="builder" type="checkbox">Include Hyperliquid builder fee (+0.1% per leg if approved)</label>
</div>
<div hidden class="settings actions" id="holding">
<label>Hours held <input id="hours" type="number" min="0" step="any"></label>
<label>Cost in bps / day <input id="daily" type="number" step="any"></label>
<small>Applied once to filled entry value. Negative rates model credits.</small></div>
</form>
<div class="message" role="alert" id="message"></div>
<div id="results"></div>
<footer>Auto uses spot except Hyperliquid perps. USD, USDC and USDT are compared at parity. Maker mode changes the fee on the same depth walk. * Editable example fee. Estimates only.</footer>`;

type Row = ReturnType<typeof compare>[number];
function ranking(r: Row, selected: boolean, best: boolean) {
	const venue = names[r.exchange];
	return `<tr data-id="${r.exchange}" data-selected="${selected}">
 <td><button class="venue" aria-pressed="${selected}"><i style="background:${colors[exchanges.indexOf(r.exchange)]}">${venue[0]}</i><span>${venue}${r.example ? " *" : ""}<small>${r.symbol} · ${r.market}</small></span>${best ? '<span class="badge">Best</span>' : ""}</button></td>
 <td>${format(r.average, 6)}</td><td>${format(r.slippageBps)} bp<small>${format(r.slippage)}</small></td>
 <td>${format(r.fees + r.builder)}<small>${format(r.rate + (r.builder ? 10 : 0))} bp</small></td>
 <td><b>${format(r.cost)}</b><small>${r.complete ? `${format(r.bps)} bps` : "Partial fill"}</small></td></tr>`;
}
function breakdown(r: Row, o: Order) {
	const [base, quote] = r.symbol.split("/");
	const parts: [string, number, string][] = [
		["Trading fee", r.fees, "#5367e5"],
		["Spread", r.spread, "#1db39c"],
		["Slippage", r.slippage, "#f3ad42"],
		["Builder fee", r.builder, "#ad80db"],
		["Holding", r.holding, "#789ab7"],
	];
	const volume = parts.reduce((sum, [, n]) => sum + Math.abs(n), 0);
	let offset = 0;
	const arcs = parts
		.map(([, n, color]) => {
			const portion = (Math.abs(n) * 100) / volume;
			const arc = `<circle cx="50" cy="50" r="43" fill="none" stroke="${color}" stroke-width="10" pathLength="100" stroke-dasharray="${portion} 100" stroke-dashoffset="-${offset}"/>`;
			offset += portion;
			return arc;
		})
		.join("");
	return `<aside><div class="subhead"><h2>Cost breakdown</h2><b>${names[r.exchange]}</b></div>
 <div class="chart"><svg viewBox="0 0 100 100" role="img" aria-label="Absolute size of each cost component">${arcs}</svg>
 <div><small>${r.complete ? "All-in cost" : "Partial cost"}</small><strong>${format(r.cost)}</strong><small>${quote} · ${format(r.bps)} bps</small></div></div>
 ${parts.map(([name, value, color]) => `<div class="line"><span><i class="dot" style="background:${color}"></i>${name}</span><b>${format(value, 4)}</b></div>`).join("")}
 ${parts.some(([, n]) => n < 0) ? "<small>Segments show absolute amounts including credits.</small>" : ""}
 <hr><div class="line">Avg. fill <b>${format(r.average, 6)}</b></div><div class="line">Filled <b>${format(r.filled, 8)} ${base}</b></div>
 <div class="line">Unfilled <b>${format(r.unfilled, 8)} ${o.unit === "quote" ? quote : base}</b></div>
 ${r.exitAverage === undefined ? "" : `<div class="line">Exit average <b>${format(r.exitAverage, 6)}</b></div><div class="line">Exit unfilled <b>${format(r.exitUnfilled, 8)} ${base}</b></div>`}
 <small>Amounts in ${quote}. Costs are measured against the local midpoint of ${format(r.mid, 6)}.</small></aside>`;
}

async function remote(
	url: string,
	q: Query,
	api: boolean,
	signal: AbortSignal,
) {
	const target = new URL(url, document.baseURI);
	if (
		!["https:", "http:"].includes(target.protocol) ||
		target.username ||
		target.password ||
		target.search
	)
		throw Error();
	if (api) {
		target.searchParams.set("symbol", q.symbol);
		target.searchParams.set("market", q.market);
		target.searchParams.set("exchanges", q.exchanges.join(","));
	}
	const response = await fetch(target, {
		credentials: "omit",
		cache: "no-store",
		referrerPolicy: "no-referrer",
		signal,
	});
	if (!response.ok) throw Error();
	const data: Snapshot = await response.json();
	if (
		data.symbol !== q.symbol ||
		typeof data.timestamp !== "string" ||
		!Number.isFinite(Date.parse(data.timestamp))
	)
		throw Error();
	const seen = new Set();
	const books = data.books
		.filter(
			(b) =>
				q.exchanges.includes(b.exchange) &&
				b.market === marketFor(b.exchange, q.market),
		)
		.map((b) => {
			if (seen.has(b.exchange) || b.symbol !== symbolFor(b.exchange, q.symbol))
				throw Error();
			seen.add(b.exchange);
			return normalize(b);
		});
	return { ...data, books };
}

class Calculator extends HTMLElement {
	private root = this.attachShadow({ mode: "open" });
	private input = (id: string) =>
		this.root.getElementById(id) as HTMLInputElement;
	private request?: AbortController;
	private data?: Snapshot;
	private selected?: Exchange;
	private side: Order["side"] = "buy";
	private mode: Order["mode"] = "taker";
	private enabled = new Set(exchanges);
	private tiers: Order["tiers"] = {};
	private rates: Record<Order["mode"], Order["rates"]> = {
		maker: {},
		taker: {},
	};
	private selection() {
		return query({
			symbol: this.input("symbol").value.trim(),
			market: this.input("market").value,
			exchanges: [...this.enabled],
		});
	}
	connectedCallback() {
		const get = this.input,
			d = this.dataset;
		this.root.innerHTML = template;
		for (const button of this.root.querySelectorAll("button"))
			button.type = "button";
		this.input("controls").onsubmit = (e) => {
			e.preventDefault();
			this.load();
		};
		get("theme").onclick = () => {
			d.theme = d.theme === "dark" ? "light" : "dark";
		};
		get("refresh").hidden = !d.api && !d.snapshotUrl;
		get("refresh").onclick = () => this.load();
		get("reset").onclick = () => this.reset();
		for (const [id, panel] of [
			["edit", "fee-settings"],
			["hold", "holding"],
		] as const)
			get(id).onclick = () => {
				const el = get(panel);
				el.hidden = !el.hidden;
				get(id).setAttribute("aria-expanded", String(!el.hidden));
				get(id).classList.toggle("active", !el.hidden);
			};
		get("all").onclick = () => {
			this.enabled = new Set(exchanges);
			this.settings();
			this.load();
		};
		get("symbol").onchange = () => this.load();
		get("symbol").oninput = () => {
			this.request?.abort();
			this.request = undefined;
			this.data = undefined;
			this.render();
			get("status").textContent = "Press Enter to load pair";
		};
		get("market").onchange = () => {
			this.rates = { maker: {}, taker: {} };
			this.settings();
			this.load();
		};
		for (const id of ["size", "hours", "daily", "unit", "builder", "trip"])
			get(id).oninput = () => this.render();
		for (const side of ["buy", "sell"] as const)
			get(side).onclick = () => {
				this.side = side;
				this.render();
			};
		for (const mode of ["maker", "taker"] as const)
			get(mode).onclick = () => {
				this.mode = mode;
				this.settings();
				this.render();
			};
		get("results").onclick = (e) => {
			const id = (e.target as Element).closest("tr")?.dataset.id as Exchange;
			if (id) {
				this.selected = id;
				this.render();
				this.root
					.querySelector<HTMLButtonElement>("tr[data-selected=true] button")
					?.focus({ preventScroll: true });
			}
		};
		this.reset();
	}
	disconnectedCallback() {
		this.request?.abort();
	}
	private reset() {
		const get = this.input,
			d = this.dataset;
		this.selected = undefined;
		this.tiers = {};
		this.rates = { maker: {}, taker: {} };
		this.side = d.side === "sell" ? "sell" : "buy";
		this.mode = d.mode === "maker" ? "maker" : "taker";
		get("trip").checked = d.roundTrip === "true";
		get("builder").checked = d.builder === "true";
		get("symbol").value = d.symbol ?? "BTC/USDT";
		get("market").value = d.market ?? "auto";
		get("size").value = d.size ?? "10000";
		get("unit").value = d.unit === "base" ? "base" : "quote";
		get("hours").value = d.hours ?? "0";
		get("daily").value = d.dailyBps ?? "0";
		try {
			this.enabled = new Set(query({ exchanges: d.exchanges }).exchanges);
		} catch {
			this.enabled.clear();
		}
		this.settings();
		this.load();
	}
	private settings() {
		const get = this.input;
		get("venues").innerHTML = exchanges
			.map((id) => {
				const market = marketFor(id, get("market").value as Query["market"]);
				if (!supported(id, market)) return "";
				const { tiers, source, example } = fees(id, market);
				const level = this.tiers[id] ?? 0;
				const rate =
					this.rates[this.mode][id] ?? (tiers[level] ?? tiers[0])[this.mode];
				return `<div class="preset"><label class="toggle"><input type="checkbox" id="on-${id}" ${this.enabled.has(id) ? "checked" : ""}>${names[id]}</label>
 <select id="tier-${id}" aria-label="${id} tier">${tiers.map(({ label }, i) => `<option value="${i}" ${i === level ? "selected" : ""}>${label}</option>`).join("")}</select>
 <input id="rate-${id}" type="number" step="any" value="${rate}" aria-label="${id} ${this.mode} bps">
 <a href="${source}" target="_blank" rel="noreferrer">${example ? "Example*" : "Source"} ↗</a></div>`;
			})
			.join("");
		for (const id of exchanges) {
			if (!get(`on-${id}`)) continue;
			get(`on-${id}`).onchange = () => {
				if (get(`on-${id}`).checked) this.enabled.add(id);
				else this.enabled.delete(id);
				this.load();
			};
			get(`tier-${id}`).onchange = () => {
				this.tiers[id] = Number(get(`tier-${id}`).value);
				delete this.rates.maker[id];
				delete this.rates.taker[id];
				this.settings();
				this.render();
			};
			get(`rate-${id}`).oninput = () => {
				this.rates[this.mode][id] = get(`rate-${id}`).valueAsNumber;
				this.render();
			};
		}
	}
	private async load() {
		const get = this.input,
			d = this.dataset;
		this.request?.abort();
		const controller = new AbortController();
		this.request = controller;
		this.data = undefined;
		this.render();
		get("status").textContent = "Loading books…";
		let q: Query;
		try {
			q = this.selection();

			const [base, quote] = q.symbol.split("/");
			get("quote").textContent = quote ?? "Quote";
			get("base").textContent = base ?? "Base";
		} catch {
			get("status").textContent = "Check selection";
			get("message").textContent =
				"Enter BASE/QUOTE and select at least one venue.";
			return;
		}
		const url = d.snapshotUrl || d.api;
		const timer = setTimeout(() => controller.abort(), 20000);
		try {
			const data = url
				? await remote(url, q, !d.snapshotUrl, controller.signal)
				: sample(q);
			if (controller.signal.aborted) return;
			this.data = data;
			const date = new Date(data.timestamp)
				.toISOString()
				.replace("T", " ")
				.slice(0, 19);
			get("status").innerHTML =
				`<b>${data.sample ? "Synthetic snapshot" : "Book snapshot"}</b>${date} UTC`;
			this.render();
		} catch {
			if (controller !== this.request) return;
			get("status").textContent = "No snapshot";
			get("message").textContent = url
				? "Snapshot unavailable. Check the URL, CORS and symbol."
				: "Demo pairs: BTC/USDT, ETH/USDT or SOL/USDT. Connect a snapshot API for other symbols.";
		} finally {
			clearTimeout(timer);
		}
	}
	private render() {
		const get = this.input;
		for (const id of ["buy", "sell", "maker", "taker"])
			get(id).setAttribute(
				"aria-pressed",
				String(id === this.side || id === this.mode),
			);
		get("count").textContent = String(
			[...this.enabled].filter((id) => get(`on-${id}`)).length,
		);
		get("message").textContent = "";
		get("results").replaceChildren();
		if (!this.data) return;
		try {
			const input = order({
				size: get("size").valueAsNumber,
				unit: get("unit").value as Order["unit"],
				side: this.side,
				mode: this.mode,
				roundTrip: get("trip").checked,
				builder: get("builder").checked,
				hours: get("hours").valueAsNumber,
				dailyBps: get("daily").valueAsNumber,
				tiers: this.tiers,
				rates: this.rates[this.mode],
			});
			const rows = compare(this.data.books, input);
			const selected =
				rows.find((r) => r.exchange === this.selected) ?? rows[0];
			if (!selected)
				throw Error("No matching books for this market and selection.");
			const missing = [...this.enabled].filter(
				(id) => get(`on-${id}`) && !rows.some((r) => r.exchange === id),
			);
			if (missing.length)
				get("message").textContent =
					`Unavailable: ${missing.map((id) => names[id]).join(", ")}`;
			get("results").innerHTML =
				`<div class="results"><section><div class="subhead"><h2>Venue ranking</h2><small>Lowest cost first · bps</small></div><div class="scroll">
 <table><thead><tr><th>Exchange</th><th>Avg. fill</th><th>Slippage</th><th>Fees</th><th>All-in cost</th></tr></thead>
 <tbody>${rows.map((r, i) => ranking(r, r === selected, i === 0 && r.complete)).join("")}</tbody></table>
 </div></section>${breakdown(selected, input)}</div>`;
		} catch (error) {
			get("message").textContent =
				error instanceof Error ? error.message : "Invalid calculation";
		}
	}
}

const tag = "execution-cost-calculator";
if (!customElements.get(tag)) customElements.define(tag, Calculator);
const script = document.currentScript;
if (
	script instanceof HTMLScriptElement &&
	(script.hasAttribute("data-embed") || !document.querySelector(tag))
) {
	const el = document.createElement(tag);
	const params = new URLSearchParams(location.search);
	for (const key of [
		"symbol",
		"exchanges",
		"market",
		"unit",
		"size",
		"side",
		"mode",
		"theme",
		"builder",
		"roundTrip",
		"hours",
		"dailyBps",
		"snapshotUrl",
		"api",
	]) {
		const fromUrl =
			script.hasAttribute("data-iframe") &&
			!["api", "snapshotUrl"].includes(key)
				? params.get(key)
				: null;
		const value = fromUrl ?? script.dataset[key];
		if (value !== undefined) el.dataset[key] = value;
	}
	if (script.parentElement === document.head)
		document.addEventListener(
			"DOMContentLoaded",
			() => document.body.append(el),
			{ once: true },
		);
	else script.after(el);
}
