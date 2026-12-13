Step 04 — OAuth-protected remote MCP server
Deployment
Item	Value
URL     https://learn-mcp-step-04.asnexatechnologies.workers.dev/mcp
Live URL	https://learn-mcp-step-04.asnexatechnologies.workers.dev
MCP endpoint	https://learn-mcp-step-04.asnexatechnologies.workers.dev/mcp
Worker name	learn-mcp-step-04
Auth base (issuer)	https://learn-mcp-step-04.asnexatechnologies.workers.dev/api/auth
Protected resource metadata	https://learn-mcp-step-04.asnexatechnologies.workers.dev/.well-known/oauth-protected-resource/mcp
Authorization server metadata	https://learn-mcp-step-04.asnexatechnologies.workers.dev/api/auth/.well-known/oauth-authorization-server
What this step delivers
Remote MCP endpoint at /mcp that refuses unauthenticated calls with 401 and a WWW-Authenticate challenge pointing at its protected resource metadata.

OAuth 2.1 authorization server (Better Auth + D1) exposing authorization, token, registration, introspection, revocation and JWKS endpoints.

Client ID Metadata Document (CIMD) support with Dynamic Client Registration (DCR) as fallback.

Browser-safe CORS handling on /mcp (preflight and error responses).

Code changes in this step
src/auth.ts: added clientRegistrationDefaultApplicationType: "infer" to the mcp() OAuth provider config, so dynamic registrations that omit application_type are classified as native when they use an http loopback or custom-scheme redirect URI.

src/index.ts: added Access-Control-Allow-Origin (reflects request Origin), Vary: Origin, allow-methods and allow-headers for /mcp, answered OPTIONS with 204 before authentication, and set the same headers on /mcp 401 responses.

Live evidence (2026-12-13, after the BETTER_AUTH_URL fix and the two changes above)
bash
U=https://learn-mcp-step-04.asnexatechnologies.workers.dev
curl -i -X POST $U/mcp -H 'content-type: application/json' -d '{}'
curl -i $U/.well-known/oauth-protected-resource/mcp
curl -s $U/api/auth/.well-known/oauth-authorization-server
curl -i -X OPTIONS $U/mcp -H 'Origin: https://claude.ai' -H 'Access-Control-Request-Method: POST'
curl -s -X POST $U/api/auth/oauth2/register -H 'content-type: application/json' -d '{"client_name":"probe","redirect_uris":["http://localhost:6274/oauth/callback"],"grant_types":["authorization_code","refresh_token"],"response_types":["code"],"token_endpoint_auth_method":"none"}'
Probe	Observed
POST /mcp without token	401, body {"jsonrpc":"2.0","error":{"code":-32000,"message":"missing authorization header"},"id":null}
WWW-Authenticate header	Bearer resource_metadata="https://learn-mcp-step-04.asnexatechnologies.workers.dev/.well-known/oauth-protected-resource/mcp", scope="mcp"
GET /mcp without token	401, same WWW-Authenticate challenge
GET /.well-known/oauth-protected-resource/mcp	200, resource=https://learn-mcp-step-04.asnexatechnologies.workers.dev/mcp, authorization_servers=[".../api/auth"], bearer_methods_supported=["header"], scopes_supported=["mcp"], DPoP algs listed
GET /api/auth/.well-known/oauth-authorization-server	200, client_id_metadata_document_supported: true, issuer=.../api/auth, authorization_endpoint, token_endpoint, registration_endpoint, introspection_endpoint, revocation_endpoint, jwks_uri, response_types_supported=["code"]
GET /api/auth/jwks	200
OPTIONS /mcp with Origin: https://claude.ai	204, access-control-allow-origin: https://claude.ai, vary: Origin, allow-methods GET,POST,DELETE,OPTIONS, allow-headers authorization,content-type,mcp-protocol-version,mcp-session-id,last-event-id
POST /mcp 401 with Origin	includes access-control-allow-origin and access-control-expose-headers: WWW-Authenticate
DCR with https redirect URIs (claude.ai, chatgpt.com)	201, client_id issued
DCR with http://localhost:6274/oauth/callback, application_type omitted	201, stored application_type: "native"
DCR with application_type: "native" + http://127.0.0.1:...	201
CIMD path with unknown client document	400 invalid_client ("Failed to fetch metadata document") — graceful, no 1101
Root cause of the earlier 1101 error
Every route returned Cloudflare 1101 because the BETTER_AUTH_URL secret on the Worker was empty. Fix applied and verified:

bash
printf '%s' 'https://learn-mcp-step-04.asnexatechnologies.workers.dev' | npx wrangler secret put BETTER_AUTH_URL
After re-setting the secret, all routes above answer correctly.

Tests
npm test: 8 test files, 69 tests passed (run after Part A changes; re-run needed after the CORS change in src/index.ts — result: <PASTE>).

Client testing
Client	How	Result
Client	How	Result
Client ID Metadata Document	client_id_metadata_document_supported: true in AS metadata	advertised and reachable
Dynamic Client Registration (https redirect)	POST /api/auth/oauth2/register with claude.ai / chatgpt.com callbacks	201
Dynamic Client Registration (loopback, application_type omitted)	server default infer	201, application_type: "native"
Claude	custom connector added against /mcp	<PASTE RESULT> — screenshot claude.png
ChatGPT	connector added against /mcp	<PASTE RESULT> — screenshot chatgpt.png
Defence
<PASTE DEFENCE LINK>

Known limitations
CORS headers are set on /mcp only. /.well-known/oauth-protected-resource/mcp, /api/auth/.well-known/oauth-authorization-server and the /api/auth/oauth2/* endpoints return no Access-Control-Allow-Origin, so a browser page driving the full OAuth flow itself would still be blocked. Server-side clients (Claude, ChatGPT, CLI clients) are unaffected.

/mcp reflects any supplied Origin instead of an allowlist. Bearer tokens are sent explicitly by clients, not attached by the browser, so the practical exposure is low; an origin allowlist would be the stricter follow-up.

Dynamic registration that omits application_type is classified by redirect URI via clientRegistrationDefaultApplicationType: "infer", documented in 
Better Auth — Clients and registration
.

Screenshots
step-04-auth/claude.png

step-04-auth/chatgpt.png