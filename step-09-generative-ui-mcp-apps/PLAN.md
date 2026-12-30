# Step 09 plan: generative UI with MCP Apps

**Phase 01 is not approved. Phase 02 is not approved.** This document is a proposal only; see HANDOFF.md for current remediation evidence.

## Goal
The goal is to build an intent-driven sales dashboard widget for the Stockroom sales assistant, using React and MCP Apps (`@modelcontextprotocol/ext-apps`). The widget will provide an interactive visualization of sales data, alongside meaningful text responses for sales queries.

## Design decisions

### 1. Widget build system
- Use Vite with `vite-plugin-singlefile` to bundle React widgets into a self-contained HTML file with inlined JavaScript and CSS for each widget. 
- Serve widgets as `ui://` resources via an MCP server resource.
- The build process must run as a pre-deploy/pre-dev script to generate the bundle.
- **Rejected alternative:** Loading React/React-DOM from CDN in the browser environment. Widgets must be self-contained for offline/restricted environment portability and reliable asset loading, and they must be served by the MCP transport for security and host-integration consistency.

### 2. Tenant isolation
- Widget resources must be scoped to the authenticated user's `orgId` as `ui://<orgId>/<widgetName>`.
- The MCP server's resource handler must resolve the caller's `orgId` and check permissions before serving the widget resource, ensuring a user cannot request a widget for a company they do not belong to.
- Widget state (if any) must be fetched via separate tool calls, which are already protected by Step 07's `RequestDatabase.forTenant`.
- **Rejected alternative:** Public widget URLs. Widget content must remain tenant-private and protected by the same session/tenant logic as data tools.

### 3. Widget structure and payload
- Keep widgets small and performant. Bundle only essential React and data-fetching logic. 
- Use the MCP App protocol (from `@modelcontextprotocol/ext-apps`) to interact with the host (Claude, ChatGPT), including event passing and state synchronization.
- **Rejected alternative:** Including full application state in the widget bundle. The widget is a view of the server's data; state should reside on the server and be fetched on demand.

## Implementation outline
1. Setup widget build infrastructure (Vite config, build script).
2. Create a base React widget component for sales data.
3. Implement the resource provider in the MCP server to serve the bundled widget.
4. Integrate the widget into a sales-related tool response.
5. Verify widget rendering in Claude and ChatGPT (as a custom MCP server).
6. Implement widget interaction (e.g., refreshing data, tool invocation from the widget).
