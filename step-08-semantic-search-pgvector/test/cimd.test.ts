/**
 * Client ID Metadata Documents: the preferred client registration.
 *
 * Two things are proved here. First, the MCP 2026-07-28 profile is actually
 * applied, so a document without the fields that profile requires is refused.
 * Second, a client whose `client_id` is an HTTPS URL gets through the real
 * authorization request: the server asks the injected transport for the
 * document, validates it, stores a client record and redirects to consent.
 *
 * The transport is a stub because these tests run in workerd with no outbound
 * network. Production passes the Workers runtime's own `fetch`; neither is a
 * hand-written CIMD fetcher.
 */

import { applyD1Migrations, env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { betterAuth } from "better-auth";
import { validateCimdMetadata } from "@better-auth/cimd";
import type { ClientMetadataResourceFetch } from "@better-auth/oauth-provider";

import { authOptions, createCimdFetch } from "../src/auth.ts";

const ORIGIN = "https://example.com";
const RESOURCE = `${ORIGIN}/mcp`;
const CLIENT_ID = "https://client.example/client-metadata.json";
const REDIRECT_URI = "https://client.example/callback";

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function pkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );

  return { verifier, challenge: base64Url(new Uint8Array(digest)) };
}

function authWithTransport(fetchClientMetadataResource: ClientMetadataResourceFetch) {
  return betterAuth(
    authOptions({
      database: env.AUTH_DB,
      baseURL: ORIGIN,
      secret: env.BETTER_AUTH_SECRET,
      fetchClientMetadataResource,
    }),
  );
}

beforeAll(async () => {
  await applyD1Migrations(env.AUTH_DB, env.TEST_MIGRATIONS);
});

describe("the MCP 2026-07-28 CIMD profile", () => {
  it("requires client_name and redirect_uris, which generic draft-02 does not", () => {
    const document = {
      client_id: CLIENT_ID,
      redirect_uris: [REDIRECT_URI],
      token_endpoint_auth_method: "none",
    };

    expect(validateCimdMetadata(CLIENT_ID, document).valid).toBe(true);

    const missingName = validateCimdMetadata(CLIENT_ID, document, {
      metadataProfile: "mcp-2026-07-28",
    });
    expect(missingName.valid).toBe(false);
    if (!missingName.valid) expect(missingName.error).toContain("client_name");

    const missingRedirects = validateCimdMetadata(
      CLIENT_ID,
      { ...document, client_name: "Claude Web", redirect_uris: undefined },
      { metadataProfile: "mcp-2026-07-28" },
    );
    expect(missingRedirects.valid).toBe(false);
    if (!missingRedirects.valid) {
      expect(missingRedirects.error).toContain("redirect_uris");
    }
  });
});

describe("CIMD fetch diagnostics", () => {
  it("classifies network failures without logging request secrets", async () => {
    const events: string[] = [];
    const fetcher = createCimdFetch(async () => { throw new Error("socket failed"); }, (event) => events.push(event));
    await expect(fetcher(CLIENT_ID, { headers: { authorization: "Bearer secret" } })).rejects.toThrow("network failure");
    expect(events).toEqual(["network failure while fetching client metadata"]);
    expect(events.join(" ")).not.toContain("secret");
  });

  it.each([301, 302, 303, 307, 308])("rejects HTTP %i and forces manual redirect handling", async (status) => {
    const events: string[] = [];
    let redirectMode: RequestInit["redirect"];
    const fetcher = createCimdFetch(async (_input, init) => {
      redirectMode = init?.redirect;
      return new Response(null, { status, headers: { location: "https://other.example/meta" } });
    }, (event) => events.push(event));
    const response = await fetcher(CLIENT_ID);
    expect(redirectMode).toBe("manual");
    expect(response.status).toBe(status);
    expect(events[0]).toContain("rejected redirect");
  });

  it("logs non-200 responses, while permitting 304", async () => {
    const events: string[] = [];
    const bad = createCimdFetch(async () => new Response("unavailable", { status: 503 }), (event) => events.push(event));
    expect((await bad(CLIENT_ID)).status).toBe(503);
    expect(events[0]).toContain("non-200 status");
    const cached = createCimdFetch(async () => new Response(null, { status: 304 }), (event) => events.push(event));
    expect((await cached(CLIENT_ID)).status).toBe(304);
    expect(events).toHaveLength(1);
  });

  it("logs invalid JSON and a client_id mismatch", async () => {
    const events: string[] = [];
    const invalid = createCimdFetch(async () => new Response("{bad json", { status: 200 }), (event) => events.push(event));
    await invalid(CLIENT_ID);
    const mismatch = createCimdFetch(async () => Response.json({ client_id: "https://other.example/meta" }), (event) => events.push(event));
    await mismatch(CLIENT_ID);
    expect(events).toEqual([
      "client metadata response contains invalid JSON",
      "client metadata client_id does not exactly match the fetched URL",
    ]);
  });
});

describe("a client that identifies itself with a metadata document", () => {
  it("is discovered, registered and sent on to consent", async () => {
    const requested: Array<{ url: string; redirect: RequestInit["redirect"] }> = [];

    const fetchClientMetadataResource: ClientMetadataResourceFetch = async (
      input,
      init,
    ) => {
      const url =
        input instanceof Request
          ? input.url
          : input instanceof URL
            ? input.toString()
            : input;
      requested.push({ url, redirect: init?.redirect });

      if (url !== CLIENT_ID) {
        return new Response("not found", { status: 404 });
      }

      return Response.json({
        client_id: CLIENT_ID,
        client_name: "Claude Web",
        redirect_uris: [REDIRECT_URI],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
        scope: "mcp",
      });
    };

    const auth = authWithTransport(fetchClientMetadataResource);

    const signUp = await auth.api.signUpEmail({
      body: {
        name: "CIMD Client",
        email: "cimd@karachifoods.example",
        password: "correct-horse-battery",
      },
      asResponse: true,
    });
    expect(signUp.status).toBe(200);

    const cookie = signUp.headers.get("set-cookie")?.split(";")[0];
    expect(cookie).toBeTruthy();

    const { challenge } = await pkce();

    const authorizeQuery = new URLSearchParams({
      response_type: "code",
      client_id: CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      scope: "mcp",
      state: crypto.randomUUID(),
      code_challenge: challenge,
      code_challenge_method: "S256",
      resource: RESOURCE,
    });

    const authorize = await auth.handler(
      new Request(`${ORIGIN}/api/auth/oauth2/authorize?${authorizeQuery}`, {
        headers: { cookie: cookie ?? "" },
      }),
    );

    // The server fetched exactly the client_id URL, and never followed a
    // redirect while doing it.
    expect(requested).toHaveLength(1);
    expect(requested[0]?.url).toBe(CLIENT_ID);
    expect(requested[0]?.redirect).toBe("manual");

    expect(authorize.status).toBe(302);
    expect(authorize.headers.get("location")).toMatch(/^\/consent\?/);

    const client = await env.AUTH_DB.prepare(
      "SELECT clientId, name FROM oauthClient WHERE clientId = ?",
    )
      .bind(CLIENT_ID)
      .first<{ clientId: string; name: string | null }>();

    expect(client?.clientId).toBe(CLIENT_ID);
    expect(client?.name).toBe("Claude Web");
  });

  it("rejects an authorization redirect absent from the CIMD redirect_uris", async () => {
    const fetchClientMetadataResource: ClientMetadataResourceFetch = async () => Response.json({
      client_id: CLIENT_ID,
      client_name: "Claude Web",
      redirect_uris: [REDIRECT_URI],
      grant_types: ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: "mcp",
    });
    const auth = authWithTransport(fetchClientMetadataResource);
    const signUp = await auth.api.signUpEmail({
      body: {
        name: "CIMD Redirect Check",
        email: "cimd-redirect-check@karachifoods.example",
        password: "correct-horse-battery",
      },
      asResponse: true,
    });
    const cookie = signUp.headers.get("set-cookie")?.split(";")[0] ?? "";
    const { challenge } = await pkce();
    const unregistered = "https://attacker.example/callback";
    const query = new URLSearchParams({
      response_type: "code",
      client_id: CLIENT_ID,
      redirect_uri: unregistered,
      scope: "mcp",
      state: crypto.randomUUID(),
      code_challenge: challenge,
      code_challenge_method: "S256",
      resource: RESOURCE,
    });
    const response = await auth.handler(new Request(`${ORIGIN}/api/auth/oauth2/authorize?${query}`, {
      headers: { cookie },
      redirect: "manual",
    }));

    expect(response.status).toBe(302);
    expect(response.headers.get("location") ?? "").toContain("/error?");
    expect(response.headers.get("location") ?? "").not.toContain("attacker.example");
    expect(response.headers.get("location") ?? "").toContain("invalid_redirect");
  });
});
