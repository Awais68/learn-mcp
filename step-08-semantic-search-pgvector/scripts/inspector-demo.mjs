#!/usr/bin/env node
// Run against a local or deployed step 08 MCP server with two configured
// bearer tokens: an admin in tenant A and a member of an empty tenant.
import { existsSync, readFileSync } from "node:fs";

const envPath = ".dev.vars";
if (!existsSync(envPath)) {
  console.error(`Missing ${envPath}. Create it from .dev.vars.example and add: MCP_DEMO_URL, MCP_DEMO_TENANT_A_ADMIN_TOKEN, MCP_DEMO_EMPTY_TENANT_TOKEN.`);
  process.exit(1);
}

// Load only the values this demo needs. Shell variables take precedence.
for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
  const entry = line.trim();
  if (!entry || entry.startsWith("#")) continue;
  const equals = entry.indexOf("=");
  if (equals < 1) continue;
  const key = entry.slice(0, equals).trim();
  let value = entry.slice(equals + 1).trim();
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    value = value.slice(1, -1);
  }
  if (process.env[key] === undefined) process.env[key] = value;
}

const required = [
  "MCP_DEMO_URL",
  "MCP_DEMO_TENANT_A_ADMIN_TOKEN",
  "MCP_DEMO_EMPTY_TENANT_TOKEN",
];
const missing = required.filter((name) => !process.env[name]?.trim());
if (missing.length) {
  console.error(`Missing required variables in ${envPath}: ${missing.join(", ")}`);
  process.exit(1);
}

const endpoint = new URL(process.env.MCP_DEMO_URL);
if (!endpoint.pathname.endsWith("/mcp")) {
  console.error("MCP_DEMO_URL must point to the server's /mcp endpoint.");
  process.exit(1);
}

let requestId = 0;
async function callTool(label, token, name, args) {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: ++requestId,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const raw = await response.text();
  console.log(`\n${label} (HTTP ${response.status})`);
  console.log(raw);
  if (!response.ok) throw new Error(`${label} failed with HTTP ${response.status}.`);
}

await callTool("Add sample policy document for tenant A", process.env.MCP_DEMO_TENANT_A_ADMIN_TOKEN, "add_policy_document", {
  documentId: "inspector-demo-return-policy",
  title: "Stockroom returns policy",
  source: "inspector-demo.md",
  content: "Stockroom Returns Policy\nUnused items may be returned within 30 days of purchase. The customer must provide the order number and the item must be in its original packaging. Refunds are issued to the original payment method after inspection.",
});
await callTool("Search policies for tenant A", process.env.MCP_DEMO_TENANT_A_ADMIN_TOKEN, "search_sales_policy", {
  question: "How many days does a customer have to return an unused item?",
});
await callTool("Unrelated search for tenant A", process.env.MCP_DEMO_TENANT_A_ADMIN_TOKEN, "search_sales_policy", {
  question: "What is the recipe for baking sourdough bread?",
});
await callTool("Search tenant with no documents", process.env.MCP_DEMO_EMPTY_TENANT_TOKEN, "search_sales_policy", {
  question: "What is Stockroom's returns policy?",
});
