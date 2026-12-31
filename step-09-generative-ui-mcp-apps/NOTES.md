# Step 09 - Generative UI with MCP Apps

**Live MCP URL:** https://learn-mcp-step-09.asnexatechnologies.workers.dev/mcp

## What I built
A remote MCP server on Cloudflare Workers (Stockroom) that shows three small React screens inside the chat:
- Orders table (tool: listorders)
- Sales chart (tool: getsalessummary)
- Order form (tool: openorderform, which submits through createorder)

Every screen is a self-contained HTML resource linked to its tool. The server picks one of three fixed screens. There is no model-written HTML.

## Why I built it this way
- A table and chart are easier to read than raw JSON text.
- Each widget gets data only from authenticated server tools. The company is checked on every tool call, so one company never sees another company's data.
- Text results still work when a client cannot show the widget.
- Data is stored in Neon Postgres (database step07_shared) through Hyperdrive, with row-level security per company.

## How to run
1. Copy .dev.vars.example to .dev.vars and fill in the values.
2. npm install
3. npm run buildwidgets
4. npm run dev (local) or npm run deploy (Cloudflare)
5. Add the live MCP URL above as a custom connector in ChatGPT or Claude.

## Problems I hit
- The seed script wrote data to the neondb database, but the Worker's Hyperdrive reads step07_shared. I changed the database name in .dev.vars and seeded again.
- Orders only showed for a clear date range (seed data starts 2025-12-01).

## ChatGPT vs Claude
- ChatGPT: sales data and chart worked in my test. TODO: note how the orders table and order form looked.
- Claude: TODO - write what I saw (rendering, theme, callbacks, errors).
