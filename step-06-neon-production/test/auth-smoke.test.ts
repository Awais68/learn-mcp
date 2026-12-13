/**
 * Phase 1 smoke test: does Better Auth boot inside workerd, and does it talk
 * to D1?
 *
 * Nothing about MCP here. This is the question everything else in the step
 * rests on, so it is asked first and on its own: build the auth instance in
 * the Workers runtime, create the schema in the local D1 database, sign a
 * user up with email and password, and check that the side effect this step
 * depends on happened — the user's personal company exists and they own it.
 */

import { applyD1Migrations, env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";

import { createAuth } from "../src/auth.ts";

const email = "owner@karachifoods.example";
const password = "correct-horse-battery";

beforeAll(async () => {
  await applyD1Migrations(env.AUTH_DB, env.TEST_MIGRATIONS);
});

describe("Better Auth on D1, inside workerd", () => {
  it("creates the schema and then has tables to read", async () => {
    const tables = await env.AUTH_DB.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    ).all<{ name: string }>();

    const names = tables.results.map((row) => row.name);
    expect(names).toContain("user");
    expect(names).toContain("session");
    expect(names).toContain("member");
    expect(names).toContain("organization");
    expect(names).toContain("jwks");
    expect(names).toContain("oauthClient");
  });

  it("boots the auth instance", async () => {
    const auth = createAuth(env);
    expect(typeof auth.handler).toBe("function");
  });

  it("signs a user up, and gives them a personal company they own", async () => {
    const auth = createAuth(env);

    const response = await auth.api.signUpEmail({
      body: { name: "Ayesha", email, password },
      asResponse: true,
    });

    expect(response.status).toBe(200);

    const user = await env.AUTH_DB.prepare(
      "SELECT id, email FROM user WHERE email = ?",
    )
      .bind(email)
      .first<{ id: string; email: string }>();

    expect(user).not.toBeNull();

    const membership = await env.AUTH_DB.prepare(
      "SELECT organizationId, role FROM member WHERE userId = ?",
    )
      .bind(user!.id)
      .first<{ organizationId: string; role: string }>();

    expect(membership).not.toBeNull();
    expect(membership!.role).toBe("owner");

    const company = await env.AUTH_DB.prepare(
      "SELECT id, name FROM organization WHERE id = ?",
    )
      .bind(membership!.organizationId)
      .first<{ id: string; name: string }>();

    expect(company).not.toBeNull();
    expect(company!.name).toContain("owner");
  });

  it("puts that company on the session the sign-in created", async () => {
    const auth = createAuth(env);

    const response = await auth.api.signInEmail({
      body: { email, password },
      asResponse: true,
    });

    expect(response.status).toBe(200);

    const session = await env.AUTH_DB.prepare(
      "SELECT activeOrganizationId FROM session ORDER BY createdAt DESC LIMIT 1",
    ).first<{ activeOrganizationId: string | null }>();

    expect(session?.activeOrganizationId).toBeTruthy();
  });
});
