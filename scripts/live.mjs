if (process.env.RUN_LIVE_TESTS !== "1") {
	console.error(
		"Live reads disabled. Set RUN_LIVE_TESTS=1 to enable public network requests.",
	);
	process.exit(1);
}
const { loopback, checkPage } = await import("./page.mjs");
const { names, exchanges, calculate } = await import("../dist/index.js");
const { server, origin } = await loopback();
try {
	const page = await checkPage(origin).catch(() => undefined);
	let ok =
		page?.rows === exchanges.length &&
		page.status.includes("Book snapshot") &&
		!page.snapshot?.sample;
	for (const exchange of exchanges) {
		const book = page?.snapshot?.books.find((b) => b.exchange === exchange);
		try {
			const result = calculate(book, { size: 10000 });
			if (!result.complete) throw Error();
			console.log(
				names[exchange],
				book.symbol,
				book.market,
				"OK",
				result.bps.toFixed(3),
				"bps",
			);
		} catch {
			console.error(
				names[exchange],
				"FAIL: book, calculation or fill unavailable",
			);
			ok = false;
		}
	}
	if (!ok) process.exitCode = 1;
} finally {
	server.close();
}
