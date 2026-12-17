/**
 * Who is calling, and for which company — resolved once per request.
 *
 * The verified access token already says both: `sub` is the user and `org_id`
 * is the company chosen when they connected (see `src/auth.ts`). This module
 * exists because a token is a snapshot. It was signed minutes or hours ago,
 * and in the meantime the person may have been removed from the company or
 * demoted. So the claims are treated as a *claim*, and the membership row is
 * read again, from the database, on every request:
 *
 *   - no membership for that user and company → the request is refused, and
 *     no data is read;
 *   - a different role than the token says → the database wins.
 *
 * That is the difference between "this token was valid when issued" and "this
 * person may do this now". Step 07 grows this module into the tenant router;
 * steps 12 to 16 re-check the same way inside background work.
 */

import type { Auth } from "./auth.ts";
import { findMembership, findMembershipInOrganization } from "./auth.ts";
import type { TenantRoute } from "./tenant-router.ts";

/** A verified caller: the only source of identity the rest of the server uses. */
export type Caller = TenantRoute & {
  /** Better Auth's user id, from the token's `sub` claim. */
  userId: string;
  /** The company this request acts for. Never comes from tool input. */
  orgId: string;
  /** The role the database says they hold right now, not what the token said. */
  role: string;
  /** Correlates this request without recording credentials or business data. */
  requestId: string;
};

export type TenantContext = Caller;

export type TenantEnvelope = {
  orgId: string;
  userId: string;
  requestId: string;
};

/** Names every per-company KV value with the verified company id. */
export function tenantKey(ctx: TenantContext, ...parts: string[]): string {
  if (parts.some((part) => part.length === 0 || part.includes(":"))) {
    throw new Error("Tenant key parts must be non-empty and cannot contain colons.");
  }
  return [`org`, ctx.orgId, ...parts].join(":");
}

/** Names per-user Durable Objects from verified identity, never tool input. */
export function tenantObjectName(ctx: TenantContext): string {
  return `org:${ctx.orgId}:user:${ctx.userId}`;
}

export function tenantEnvelope(ctx: TenantContext): TenantEnvelope {
  return { orgId: ctx.orgId, userId: ctx.userId, requestId: ctx.requestId };
}

/** Why a request with a structurally valid token was still refused. */
export type CallerRefusal =
  | { reason: "no-subject" }
  | { reason: "no-company" }
  | { reason: "not-a-member"; userId: string; orgId: string }
  | { reason: "wrong-company"; userId: string; orgId: string };

export type CallerResult =
  | { ok: true; caller: Caller }
  | { ok: false; refusal: CallerRefusal };

/** The claims this server reads off a verified access token. */
export type AccessTokenClaims = {
  sub?: unknown;
  org_id?: unknown;
  org_role?: unknown;
};

/** A one-line, non-leaky explanation for the client. */
export function refusalMessage(refusal: CallerRefusal): string {
  switch (refusal.reason) {
    case "no-subject":
      return "This token does not identify a user. Sign in again from your app's connector settings.";
    case "no-company":
      return "This token does not name a company. Disconnect and reconnect the server so a new token is issued.";
    case "not-a-member":
      return "You are no longer a member of this company. Ask an administrator to add you again, then reconnect.";
    case "wrong-company":
      return "This token was issued for a company you are not a member of. Disconnect and reconnect the server.";
  }
}

/**
 * Turns verified token claims into a `Caller`, re-checking membership in D1.
 *
 * Takes the auth instance rather than the raw database so the lookup goes
 * through Better Auth's own adapter — the same path that wrote the row, so
 * this file needs to know nothing about how D1 stores ids or dates.
 */
export async function resolveCaller(
  auth: Auth,
  claims: AccessTokenClaims,
  requestId = crypto.randomUUID(),
): Promise<CallerResult> {
  const userId = typeof claims.sub === "string" ? claims.sub : null;
  if (userId === null) return { ok: false, refusal: { reason: "no-subject" } };

  const tokenOrgId = typeof claims.org_id === "string" ? claims.org_id : null;
  if (tokenOrgId === null) return { ok: false, refusal: { reason: "no-company" } };

  const context = await auth.$context;
  const membership = await findMembershipInOrganization(
    context.adapter,
    userId,
    tokenOrgId,
  );

  // No matching company: membership was removed or this token is stale.
  if (membership === null) {
    const anotherMembership = await findMembership(context.adapter, userId);
    if (anotherMembership !== null) {
      return {
        ok: false,
        refusal: { reason: "wrong-company", userId, orgId: tokenOrgId },
      };
    }
    return {
      ok: false,
      refusal: { reason: "not-a-member", userId, orgId: tokenOrgId },
    };
  }

  return {
    ok: true,
    caller: {
      userId,
      orgId: membership.organizationId,
      // The database's role, not the token's. A demotion takes effect here.
      role: membership.role,
      tier: "shared",
      databaseBindingName: "HYPERDRIVE",
      requestId,
    },
  };
}

/**
 * Reads the caller back out of the MCP request's auth info.
 *
 * The caller is resolved in the Worker's `fetch`, before the MCP handler is
 * asked to serve anything, and travels to the per-request server factory in
 * `AuthInfo.extra`. Doing it there rather than inside the factory keeps every
 * refusal an HTTP response with a real status code, instead of an opaque
 * JSON-RPC internal error.
 */
export const CALLER_KEY = "io.panaversity.stockroom/caller";

export function callerFrom(authInfo: { extra?: Record<string, unknown> } | undefined): Caller {
  const caller = authInfo?.extra?.[CALLER_KEY];

  // Unreachable through the Worker's own routing: `/mcp` is only ever served
  // after `resolveCaller` has succeeded. It throws rather than inventing an
  // empty caller, because an empty caller would be a tenant with no name —
  // and `org:undefined:` is exactly the kind of key that reads another
  // company's data.
  if (!isCaller(caller)) {
    throw new Error(
      "No verified caller on this request. /mcp must not be served without one.",
    );
  }

  return caller;
}

function isCaller(value: unknown): value is Caller {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<Caller>;
  return (
    typeof candidate.userId === "string" &&
    candidate.userId.length > 0 &&
    typeof candidate.orgId === "string" &&
    candidate.orgId.length > 0 &&
    typeof candidate.role === "string" &&
    candidate.role.length > 0 &&
    (candidate.tier === "shared" || candidate.tier === "enterprise") &&
    (candidate.databaseBindingName === "HYPERDRIVE" ||
      candidate.databaseBindingName === "ENTERPRISE_HYPERDRIVE") &&
    typeof candidate.requestId === "string" &&
    candidate.requestId.length > 0
  );
}
