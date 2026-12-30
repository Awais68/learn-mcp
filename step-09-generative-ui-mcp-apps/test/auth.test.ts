/**
 * The gate: what happens before any tool runs.
 *
 * Four things are checked here, in the order a client meets them:
 *
 *   1. an unauthenticated call is refused with a challenge that says where
 *      to sign in (RFC 6750 + RFC 9728);
 *   2. the discovery documents that challenge points at are actually served,
 *      and say the right things;
 *   3. a token obtained through the real OAuth flow carries the company, and
 *      is accepted;
 *   4. a token that was fine when minted stops working the moment the
 *      membership behind it changes.
 *
 * Point 4 is the one worth re-reading. Everything else is standard OAuth; a
 * live membership check on every request is what makes removing somebody
 * from a company take effect now rather than in an hour.
 */

import { applyD1Migrations, env, SELF } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";

import { as, sendRaw, sendUnauthenticated } from "./mcp.ts";
import {
  connect,
  moveToNewCompany,
  ORIGIN,
  RESOURCE,
  removeFromCompany,
} from "./oauth.ts";

beforeAll(async () => {
  await applyD1Migrations(env.AUTH_DB, env.TEST_MIGRATIONS);
});

describe("/mcp browser headers", () => {
  it("sends no CORS headers for trusted or untrusted Origin values", async () => {
    for (const origin of ["https://client.example", "https://untrusted.example"]) {
      const response = await SELF.fetch(`${ORIGIN}/mcp`, {
        method: "POST",
        headers: {
          origin,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
      expect(response.headers.has("access-control-allow-origin")).toBe(false);
    }
  });
});

describe("an unauthenticated call", () => {
  it("is refused with 401 and a challenge naming where to sign in", async () => {
    const response = await sendUnauthenticated("tools/list");

    expect(response.status).toBe(401);

    const challenge = response.headers.get("www-authenticate") ?? "";
    expect(challenge).toMatch(/^Bearer /);
    // The pointer a client follows to find the authorization server.
    expect(challenge).toContain(
      `resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource/mcp"`,
    );
    // And the scope it should ask for.
    expect(challenge).toContain('scope="mcp"');
  });

  it("never reaches a tool", async () => {
    const response = await sendUnauthenticated("tools/call", {
      name: "describe_schema",
      arguments: {},
    });

    expect(response.status).toBe(401);
    expect(await response.text()).not.toContain("structuredContent");
  });
});

describe("a bad token", () => {
  it("is refused: nonsense instead of a JWT", async () => {
    const response = await sendRaw("tools/list", {}, "not-a-token");

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("invalid_token");
  });

  it("is refused: a real token with its signature tampered with", async () => {
    const connection = await connect({
      email: "tamper@karachifoods.example",
      password: "correct-horse-battery",
    });

    const [header, payload] = connection.accessToken.split(".");
    const forged = `${header}.${payload}.${"A".repeat(86)}`;

    const response = await sendRaw("tools/list", {}, forged);

    expect(response.status).toBe(401);
  });
});

describe("the discovery documents", () => {
  it("describe this server as the protected resource", async () => {
    const response = await SELF.fetch(
      `${ORIGIN}/.well-known/oauth-protected-resource/mcp`,
    );

    expect(response.status).toBe(200);

    const metadata = (await response.json()) as {
      resource: string;
      authorization_servers: string[];
      scopes_supported?: string[];
    };

    expect(metadata.resource).toBe(RESOURCE);
    expect(metadata.authorization_servers).toEqual([`${ORIGIN}/api/auth`]);
    expect(metadata.scopes_supported).toContain("mcp");
  });

  it("are served at the root, in every form a client may ask for", async () => {
    // Protected-resource metadata is answered on the path as it arrives;
    // authorization-server metadata is re-routed under /api/auth. Both are
    // here because the two need opposite handling in `src/index.ts`, and a
    // library update could silently swap which is which.
    for (const path of [
      "/.well-known/oauth-protected-resource",
      "/.well-known/oauth-protected-resource/mcp",
      "/.well-known/oauth-authorization-server",
      "/.well-known/oauth-authorization-server/api/auth",
    ]) {
      const response = await SELF.fetch(`${ORIGIN}${path}`);
      expect(response.status, `${path} should be served`).toBe(200);
    }
  });

  it("do not include OIDC discovery, because this is not an identity provider", async () => {
    // Better Auth serves /.well-known/openid-configuration only when an
    // `openid` scope exists. This server issues one scope, `mcp`, so the
    // document would have nothing to say and is not served. Asserted so that
    // adding `openid` later is a deliberate decision with a failing test
    // behind it, not an accident.
    const response = await SELF.fetch(`${ORIGIN}/.well-known/openid-configuration`);

    expect(response.status).toBe(404);
  });

  it("point at an authorization server that can register a client and sign one in", async () => {
    const metadata = (await (
      await SELF.fetch(`${ORIGIN}/.well-known/oauth-authorization-server`)
    ).json()) as {
      issuer: string;
      registration_endpoint?: string;
      client_id_metadata_document_supported?: boolean;
      authorization_endpoint: string;
      token_endpoint: string;
      jwks_uri: string;
    };

    expect(metadata.issuer).toBe(`${ORIGIN}/api/auth`);
    // CIMD is preferred: the `cimd()` plugin advertises the flag a client
    // checks before sending an HTTPS URL as its `client_id`.
    expect(metadata.client_id_metadata_document_supported).toBe(true);
    // Dynamic Client Registration stays as the fallback the spec allows.
    expect(metadata.registration_endpoint).toBe(`${ORIGIN}/api/auth/oauth2/register`);
    expect(metadata.authorization_endpoint).toBe(`${ORIGIN}/api/auth/oauth2/authorize`);
    expect(metadata.token_endpoint).toBe(`${ORIGIN}/api/auth/oauth2/token`);
    expect(metadata.jwks_uri).toBe(`${ORIGIN}/api/auth/jwks`);
  });
});

describe("a token from the real OAuth flow", () => {
  it("names the user and their company, and is bound to this server", async () => {
    const connection = await connect({
      email: "claims@karachifoods.example",
      password: "correct-horse-battery",
    });

    expect(connection.claims.sub).toBe(connection.userId);
    // The company, signed into the token rather than asserted by the caller.
    expect(connection.claims.org_id).toBe(connection.orgId);
    expect(connection.claims.org_role).toBe("owner");
    // RFC 8707: a token minted for some other server would not be accepted.
    expect(connection.claims.aud).toBe(RESOURCE);
    expect(connection.claims.iss).toBe(`${ORIGIN}/api/auth`);
    expect(connection.claims.scope).toBe("mcp");
  });

  it("is accepted by /mcp", async () => {
    const connection = await connect({
      email: "accepted@karachifoods.example",
      password: "correct-horse-battery",
    });

    const result = await as(connection).call("tools/list");

    expect(result.tools.map((tool: { name: string }) => tool.name).sort()).toEqual([
      "add_policy_document",
      "answer_business_question",
      "compare_designs",
      "create_order",
      "describe_schema",
      "find_products",
      "get_company_settings",
      "get_sales_summary",
      "invite_member",
      "list_company_members",
      "list_my_companies",
      "list_orders",
      "lookup_customers",
      "lookup_products",
      "open_order_form",
      "remove_member",
      "search_sales_policy",
      "update_company_settings",
    ]);
  });

  it("gives two people in two companies two different company ids", async () => {
    const first = await connect({
      email: "one@companyone.example",
      password: "correct-horse-battery",
    });
    const second = await connect({
      email: "two@companytwo.example",
      password: "correct-horse-battery",
    });

    expect(first.orgId).not.toBe(second.orgId);
    expect(first.userId).not.toBe(second.userId);
  });
});

describe("a token that outlives its membership", () => {
  it("stops working the moment the person is removed from the company", async () => {
    const connection = await connect({
      email: "removed@karachifoods.example",
      password: "correct-horse-battery",
    });

    // It works now.
    expect(await as(connection).call("tools/list")).toBeTruthy();

    // The same token, after an administrator removes them.
    await removeFromCompany(connection.userId);

    const response = await sendRaw("tools/list", {}, connection.accessToken);

    expect(response.status).toBe(403);
    expect(await response.text()).toContain("no longer a member");
  });

  it("stops working when the company in the token is no longer theirs", async () => {
    const connection = await connect({
      email: "moved@karachifoods.example",
      password: "correct-horse-battery",
    });

    expect(await as(connection).call("tools/list")).toBeTruthy();

    const newCompanyId = await moveToNewCompany(connection.userId);
    expect(newCompanyId).not.toBe(connection.orgId);

    const response = await sendRaw("tools/list", {}, connection.accessToken);

    // Refused rather than quietly served as the new company: the token says
    // which company this connection is for, and it is now out of date.
    expect(response.status).toBe(403);
    expect(await response.text()).toContain("not a member of");
  });
});
