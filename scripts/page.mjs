import { JSDOM } from "jsdom";
import assert from "node:assert/strict";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { createApp } from "../dist/server.js";

export async function loopback() {
	const server = createApp();
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

// Execute the served HTML and its own script, capturing the exact API
// response rendered by the component instead of making a second book read.
export async function checkPage(url) {
	let snapshot;
	const { window } = await JSDOM.fromURL(url, {
		resources: "usable",
		runScripts: "dangerously",
		beforeParse(window) {
			window.fetch = async (target) => {
				assert.equal(target.origin, new URL(url).origin);
				assert.equal(target.pathname, "/api/snapshot");
				const response = await fetch(target.href);
				snapshot = await response.clone().json();
				return response;
			};
		},
	});
	try {
		for (let attempt = 0; attempt < 500; attempt++) {
			const root = window.document.querySelector(
				"execution-cost-calculator",
			)?.shadowRoot;
			if (
				root &&
				(root.querySelector("tbody") ||
					root.getElementById("message").textContent)
			) {
				return {
					snapshot,
					rows: root.querySelectorAll("tbody tr").length,
					status: root.getElementById("status").textContent,
				};
			}
			await delay(50);
		}
		throw Error("Served widget timed out");
	} finally {
		window.close();
	}
}
