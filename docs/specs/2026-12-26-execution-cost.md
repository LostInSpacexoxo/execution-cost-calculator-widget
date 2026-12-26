# Execution cost calculator v0.1.0

## Goal
Compare public L2 execution costs across the ten requested Siebly SDKs in a reusable browser widget, ESM package and CLI. Never collect credentials or submit orders.

## Decisions
- Share strict TypeScript book normalization, depth walking, fee schedules and ranking between browser and Node. Keep SDK imports in Node only.
- Model spread from midpoint to touch and slippage from touch to VWAP. Apply selectable maker/taker fees to actual turnover. Model a round trip by reversing filled base against the other side. Show incomplete depth separately from ranked quotes.
- Support spot, perpetual and a venue-appropriate default. Disclose quote substitutions, contract units, timestamps, holding assumptions and example rates.
- Serve a static Shadow DOM demo and public snapshot JSON on loopback. Support a timestamped offline sample and configurable public JSON source without telemetry.

## Acceptance criteria
All ten adapters read public books through their SDKs. CLI help works offline. A script or iframe renders a configurable, themed comparison with editable tiers, disclosed optional Hyperliquid builder fee, breakdown and SVG. Missing books cannot masquerade as fills or live data.

## Test plan
Exercise arithmetic, validation, formatting, CLI, server, widget, every SDK and test-only attribution against local mocks. Typecheck, lint, build and smoke test an installed tarball. Gate real public reads and served-page verification on RUN_LIVE_TESTS=1 and explicit permission to access production APIs.
