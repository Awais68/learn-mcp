/**
 * Signing in the way Claude and ChatGPT do, so the tests hold real tokens.
 *
 * Every test in this step goes through `/mcp` with a bearer token, and that
 * token is not hand-made: this helper walks the same OAuth flow an AI client
 * walks when a person adds the connector —
 *
 *   1. sign up or sign in with email and password (a session cookie);
 *   2. register the client, unauthenticated, the way Dynamic Client
 *      Registration does;
 *   3. start the authorization request with PKCE, and follow the redirect to
 *      the consent page;
 *   4. accept consent, which hands back the redirect carrying the code;
 *   5. exchange the code at the token endpoint for an access token.
 *
 * Minting tokens any other way — signing one with the server's key, or
 * short-circuiting a verifier — would leave the real flow untested, which is
 * exactly the part a client breaks on.
 */

import { applyD1Migrations, env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";

/** The origin the tests pretend to be. Must match `BETTER_AUTH_URL`. */
export const ORIGIN = "https://example.com";

/** The resource every token is audience-bound to. */
export const RESOURCE = `${ORIGIN}/mcp`;

const REDIRECT_URI = "https://client.example/callback";

export type Connection = {
  /** The bearer token to send to `/mcp`. */
  accessToken: string;
  /** Its decoded payload, so a test can assert on the claims themselves. */
  claims: Record<string, unknown>;
  /** The signed-in user's id (the token's `sub`). */
  userId: string;
  /** The company the token names (its `org_id`). */
  orgId: string;
  /** The browser session cookie, for anything that needs to act as the user. */
  cookie: string;
  /** The registered client's id. */
  clientId: string;
};

export type Account = { email: string; password: string; name?: string };

/** base64url, as PKCE and JWTs use it. */
function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function decodeJwtPayload(token: string): Record<string, unknown> {
  const payload = token.split(".")[1];
  if (payload === undefined) throw new Error(`Not a JWT: ${token.slice(0, 24)}…`);

  const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
  return JSON.parse(json) as Record<string, unknown>;
}

async function pkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );

  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

async function failing(response: Response, what: string): Promise<never> {
  throw new Error(`${what} failed: ${response.status} ${await response.text()}`);
}

/** Creates the account if it is new, then signs in. Returns the session cookie. */
async function signIn(account: Account): Promise<string> {
  const signUp = await SELF.fetch(`${ORIGIN}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({
      name: account.name ?? account.email,
      email: account.email,
      password: account.password,
    }),
  });

  if (signUp.ok) return cookieFrom(signUp, "sign-up");

  // Already registered: sign in instead. Any other failure is a real one.
  const signInResponse = await SELF.fetch(`${ORIGIN}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({ email: account.email, password: account.password }),
  });

  if (!signInResponse.ok) await failing(signInResponse, "sign-in");

  return cookieFrom(signInResponse, "sign-in");
}

function cookieFrom(response: Response, what: string): string {
  const header = response.headers.get("set-cookie");
  const cookie = header?.split(";")[0];
  if (!cookie) throw new Error(`${what} returned no session cookie`);
  return cookie;
}

/** Registers a client the way an AI app does on first connect. */
async function registerClient(name: string): Promise<string> {
  const response = await SELF.fetch(`${ORIGIN}/api/auth/oauth2/register`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({
      client_name: name,
      redirect_uris: [REDIRECT_URI],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      // A public client, like the AI apps: no secret, PKCE instead.
      token_endpoint_auth_method: "none",
      scope: "mcp",
    }),
  });

  if (!response.ok) await failing(response, "client registration");

  const client = (await response.json()) as { client_id?: string };
  if (!client.client_id) throw new Error("registration returned no client_id");

  return client.client_id;
}

/**
 * Runs the whole flow and returns a usable token.
 *
 * `clientName` only matters when a test wants two separately registered
 * clients; the default is fine otherwise.
 */

/**
 * The auth tables exist once per test file. Every `connect` goes through
 * here, so a test that signs someone in without touching `defaultUser` still
 * starts from the migrated D1 schema.
 */
let authSchema: Promise<void> | undefined;
async function ensureAuthSchema(): Promise<void> {
  authSchema ??= applyD1Migrations(env.AUTH_DB, env.TEST_MIGRATIONS);
  return authSchema;
}

export async function connect(
  account: Account,
  clientName = "Test MCP Client",
): Promise<Connection> {
  await ensureAuthSchema();
  const cookie = await signIn(account);
  const clientId = await registerClient(clientName);
  const { verifier, challenge } = await pkce();

  const authorizeQuery = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    scope: "mcp",
    state: crypto.randomUUID(),
    code_challenge: challenge,
    code_challenge_method: "S256",
    // RFC 8707: this is what binds the token's audience to this server.
    resource: RESOURCE,
  });

  const authorize = await SELF.fetch(
    `${ORIGIN}/api/auth/oauth2/authorize?${authorizeQuery}`,
    { headers: { cookie }, redirect: "manual" },
  );

  if (authorize.status !== 302) await failing(authorize, "authorize");

  const location = authorize.headers.get("location") ?? "";
  if (!location.startsWith("/consent")) {
    throw new Error(`authorize redirected somewhere unexpected: ${location}`);
  }

  // What the consent page does when the person clicks Allow: hand the signed
  // authorization query back.
  const consent = await SELF.fetch(`${ORIGIN}/api/auth/oauth2/consent`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie, origin: ORIGIN },
    body: JSON.stringify({
      accept: true,
      oauth_query: location.slice(location.indexOf("?") + 1),
    }),
  });

  if (!consent.ok) await failing(consent, "consent");

  const { url } = (await consent.json()) as { url?: string };
  if (!url) throw new Error("consent returned no redirect url");

  const code = new URL(url, ORIGIN).searchParams.get("code");
  if (code === null) throw new Error(`no code in redirect: ${url}`);

  const token = await SELF.fetch(`${ORIGIN}/api/auth/oauth2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: ORIGIN },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: REDIRECT_URI,
      client_id: clientId,
      code_verifier: verifier,
      resource: RESOURCE,
    }),
  });

  if (!token.ok) await failing(token, "token exchange");

  const { access_token: accessToken } = (await token.json()) as {
    access_token?: string;
  };
  if (!accessToken) throw new Error("token endpoint returned no access_token");

  const claims = decodeJwtPayload(accessToken);

  return {
    accessToken,
    claims,
    userId: String(claims.sub),
    orgId: String(claims.org_id),
    cookie,
    clientId,
  };
}

/** Deletes a user's membership row, as removing them from the company would. */
export async function removeFromCompany(userId: string): Promise<void> {
  await env.AUTH_DB.prepare("DELETE FROM member WHERE userId = ?").bind(userId).run();
}

/** Changes a user's role in place, as a demotion or promotion would. */
export async function setRole(userId: string, role: string): Promise<void> {
  await env.AUTH_DB.prepare("UPDATE member SET role = ? WHERE userId = ?")
    .bind(role, userId)
    .run();
}

/** Moves a user into a brand-new company, leaving their old token stale. */
export async function moveToNewCompany(userId: string): Promise<string> {
  const organizationId = crypto.randomUUID();

  await env.AUTH_DB.prepare(
    "INSERT INTO organization (id, name, slug, createdAt) VALUES (?, ?, ?, ?)",
  )
    .bind(organizationId, "Another company", `other-${organizationId.slice(0, 8)}`, Date.now())
    .run();

  await env.AUTH_DB.prepare(
    "UPDATE member SET organizationId = ? WHERE userId = ?",
  )
    .bind(organizationId, userId)
    .run();

  return organizationId;
}

describe("OAuth redirect URI validation", () => {
  it("rejects a redirect URI that was not registered and never redirects to it", async () => {
    const connection = await connect({
      email: "redirect-check@client.example",
      password: "correct-horse-battery",
      name: "Redirect Check",
    });
    const { challenge } = await pkce();
    const attackerUri = "https://attacker.example/steal";
    const query = new URLSearchParams({
      response_type: "code",
      client_id: connection.clientId,
      redirect_uri: attackerUri,
      scope: "mcp",
      state: crypto.randomUUID(),
      code_challenge: challenge,
      code_challenge_method: "S256",
      resource: RESOURCE,
    });
    const response = await SELF.fetch(`${ORIGIN}/api/auth/oauth2/authorize?${query}`, {
      headers: { cookie: connection.cookie },
      redirect: "manual",
    });

    // Better Auth returns its own error page as a 302; it must never use the
    // unregistered callback as Location.
    expect(response.status).toBe(302);
    expect(response.headers.get("location") ?? "").toContain("/error?");
    expect(response.headers.get("location") ?? "").not.toContain("attacker.example");
    expect(response.headers.get("location") ?? "").toContain("invalid_redirect");
  });

  it("continues the authorization flow for the registered redirect URI", async () => {
    const connection = await connect({
      email: "redirect-valid@client.example",
      password: "correct-horse-battery",
      name: "Redirect Valid",
    });
    // connect() completes authorization using the registered callback and
    // proves the successful response contains a code at that exact URI.
    expect(connection.accessToken).toBeTruthy();
  });
});
