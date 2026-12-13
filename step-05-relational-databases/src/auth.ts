/**
 * Better Auth: who is calling, and which company they are calling for.
 *
 * This file is the only place the auth library is configured. Three things
 * come out of it:
 *
 *   1. **Sign-in.** Email and password, stored in Cloudflare D1. D1 holds
 *      auth data only; the notes stay in Workers KV (and move to Neon in
 *      step 05).
 *   2. **An OAuth authorization server.** Claude and ChatGPT do not hold a
 *      password for this server. They run OAuth when the user adds the
 *      connector, and send a token with every request. `mcp()` is Better
 *      Auth's OAuth 2.1 provider configured for MCP: it binds every issued
 *      token to this server as the audience (RFC 8707) and publishes the
 *      discovery documents clients look for after a 401.
 *   3. **Companies and roles.** The organization plugin gives every user a
 *      company (a tenant) and a role in it. A first sign-in creates the
 *      user's personal company, so there is never a signed-in user without
 *      one.
 *
 * Two deliberate choices, worth reading before changing anything:
 *
 * - **The company travels in the token, never in a tool argument.** The
 *   `org_id` and `org_role` claims below are written by the authorization
 *   server when it issues the token, and signed with it. A tool that took a
 *   company id as input would let any caller name any company.
 * - **The claims are a hint, not the authority.** `src/tenant.ts` re-reads
 *   the membership row on every request, so removing or demoting someone
 *   takes effect on their next call rather than when their token expires.
 */

import type { GenericEndpointContext } from "@better-auth/core";
import type {
  ClientMetadataResourceFetch,
  OAuthClaimExtensionInput,
} from "@better-auth/oauth-provider";
import { betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { cimd } from "@better-auth/cimd";
import { mcp } from "@better-auth/mcp";

/** The slice of the Worker's environment this module needs. */
export type AuthEnv = {
  AUTH_DB: D1Database;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
};

/** Where Better Auth's own endpoints live, under the Worker's origin. */
export const AUTH_BASE_PATH = "/api/auth";

/** The one scope this server issues. Roles, not scopes, decide what a member may do. */
export const MCP_SCOPE = "mcp";

/**
 * The organization plugin's creator role.
 *
 * The bootcamp README describes two roles, `member` and `admin`. Better
 * Auth's organization plugin makes whoever creates a company its `owner`,
 * and since a first sign-in creates a personal company, that is the role you
 * will hold yourself. Rather than fight the library, `src/roles.ts` treats
 * `owner` as "admin and then some". The deviation is recorded in NOTES.md.
 */
export const CREATOR_ROLE = "owner";

/** Adds safe, specific diagnostics around the CIMD network boundary. */
export function createCimdFetch(
  transport: ClientMetadataResourceFetch,
  log: (category: string) => void = (category) => console.error(`[CIMD] ${category}`),
): ClientMetadataResourceFetch {
  return async (input, init) => {
    let response: Response;
    try {
      // Never follow a metadata redirect. The metadata URL is the client ID,
      // so following it would change the document's authority unexpectedly.
      response = await transport(input, { ...init, redirect: "manual" });
    } catch {
      log("network failure while fetching client metadata");
      throw new Error("Client metadata network failure");
    }

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      log(`client metadata fetch rejected redirect (HTTP ${response.status})`);
      return response;
    }
    if (response.status === 304) return response;
    if (response.status !== 200) {
      log(`client metadata fetch returned non-200 status (HTTP ${response.status})`);
      return response;
    }

    let document: unknown;
    try {
      document = JSON.parse(await response.clone().text()) as unknown;
    } catch {
      log("client metadata response contains invalid JSON");
      return response;
    }

    const requestedUrl = input instanceof Request
      ? input.url
      : input instanceof URL
        ? input.toString()
        : input;
    const clientId = typeof document === "object" && document !== null && "client_id" in document
      ? (document as { client_id?: unknown }).client_id
      : undefined;
    if (clientId !== requestedUrl) {
      log("client metadata client_id does not exactly match the fetched URL");
    }
    return response;
  };
}

/** Better Auth's model names, so a typo is a compile error in one place. */
const MEMBER_MODEL = "member";
const ORGANIZATION_MODEL = "organization";

/**
 * The three adapter methods this file needs, and nothing else.
 *
 * Better Auth's own `DBAdapter` type is generic over the whole options
 * object, so the adapter reached through `auth.$context` and the one reached
 * through a request context are, to TypeScript, two different types. Naming
 * just the methods used here — with the library's own `where` value union, so
 * nothing is widened to `unknown` — accepts both. Dates and ids stay the
 * adapter's business rather than this file's, which is why none of this is
 * raw SQL: nothing here has to know how D1 stores a timestamp.
 */
type AdapterWhere = {
  field: string;
  value: string | number | boolean | string[] | number[] | Date | null;
};

type AuthAdapter = {
  create: <R>(data: { model: string; data: Record<string, unknown> }) => Promise<R>;
  findOne: <R>(data: { model: string; where: AdapterWhere[] }) => Promise<R | null>;
  findMany: <R>(data: {
    model: string;
    where?: AdapterWhere[];
    limit?: number;
    sortBy?: { field: string; direction: "asc" | "desc" };
  }) => Promise<R[]>;
};

/** What a company membership looks like wherever this server reads one. */
export type Membership = { organizationId: string; role: string };

/**
 * The origin this server publishes itself at, trimmed and checked.
 *
 * Exported so that `src/index.ts` derives the audience it *verifies* from
 * exactly the same function that built the audience Better Auth *signs*. Two
 * copies of `replace(/\/+$/, "")` in two files is how a trailing slash ends
 * up on one side only, and the symptom — every token rejected as having the
 * wrong audience — reads like a client bug.
 *
 * It rejects anything that is not an absolute http(s) URL, so a Worker
 * deployed with `BETTER_AUTH_URL` unset or malformed fails at boot with a
 * sentence that says what to fix, instead of signing tokens whose audience
 * is a URL nobody will ever ask for.
 */
export function normalizeBaseUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, "");

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(
      `BETTER_AUTH_URL must be this server's own absolute origin, for ` +
        `example https://learn-mcp-step-05.<your-subdomain>.workers.dev. ` +
        `Got ${JSON.stringify(value)}.`,
    );
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(
      `BETTER_AUTH_URL must be an http(s) URL. Got ${JSON.stringify(value)}.`,
    );
  }

  return trimmed;
}

/** A company name derived from the email of the person who signed up. */
function personalCompanyName(email: string | undefined): string {
  const local = (email ?? "my").split("@")[0] ?? "my";
  return `${local}'s company`;
}

/** A slug for that company. The organization table requires one, and it is unique. */
function personalCompanySlug(userId: string): string {
  return `personal-${userId.slice(0, 12).toLowerCase()}`;
}

/** The user's oldest membership: in this step, their one company. */
export async function findMembership(
  adapter: AuthAdapter,
  userId: string,
): Promise<Membership | null> {
  const rows = await adapter.findMany<Membership>({
    model: MEMBER_MODEL,
    where: [{ field: "userId", value: userId }],
    limit: 1,
    sortBy: { field: "createdAt", direction: "asc" },
  });

  return rows[0] ?? null;
}

/** One row of `list_company_members`: a colleague, as that tool reports them. */
export type CompanyMember = {
  userId: string;
  name: string;
  email: string;
  role: string;
  joinedAt: string | null;
};

/** What the member table holds, for the one query that reads more than a role. */
type MemberRow = {
  userId: string;
  role: string;
  createdAt?: string | Date | null;
};

/** Normalises whatever the adapter hands back for a date into an ISO string. */
function isoDate(value: string | Date | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * Everyone in one company, oldest membership first.
 *
 * The `organizationId` is never a tool argument: it comes from the caller's
 * re-checked membership (`src/tenant.ts`), so this function can only ever be
 * asked about the company the caller actually belongs to.
 *
 * One query for the memberships and then one lookup per member, which is
 * fine for a company of a few dozen and is exactly the kind of N+1 a
 * relational join removes — in step 05, where the business data moves to
 * Postgres. The page is capped by `limit` so a large company cannot return
 * a reply too big for a model's context.
 */
export async function listCompanyMembers(
  adapter: AuthAdapter,
  organizationId: string,
  limit: number,
): Promise<CompanyMember[]> {
  const rows = await adapter.findMany<MemberRow>({
    model: MEMBER_MODEL,
    where: [{ field: "organizationId", value: organizationId }],
    limit,
    sortBy: { field: "createdAt", direction: "asc" },
  });

  const members: CompanyMember[] = [];
  for (const row of rows) {
    const user = await adapter.findOne<{ name?: string; email?: string }>({
      model: "user",
      where: [{ field: "id", value: row.userId }],
    });

    members.push({
      userId: row.userId,
      // A membership whose user row is gone should not take the whole list
      // down with it, so the unknown parts are named rather than guessed.
      name: user?.name ?? "(unknown)",
      email: user?.email ?? "(unknown)",
      role: row.role,
      joinedAt: isoDate(row.createdAt),
    });
  }

  return members;
}

/** The company's display name, for a reply a person reads. Null if it is gone. */
export async function findCompanyName(
  adapter: AuthAdapter,
  organizationId: string,
): Promise<string | null> {
  const company = await adapter.findOne<{ name?: string }>({
    model: ORGANIZATION_MODEL,
    where: [{ field: "id", value: organizationId }],
  });

  return company?.name ?? null;
}

/** Finds the user's company, or creates their personal one. Returns its id. */
async function ensurePersonalCompany(
  adapter: AuthAdapter,
  userId: string,
): Promise<string> {
  const existing = await findMembership(adapter, userId);
  if (existing !== null) return existing.organizationId;

  const user = await adapter.findOne<{ email?: string }>({
    model: "user",
    where: [{ field: "id", value: userId }],
  });

  const company = await adapter.create<{ id: string }>({
    model: ORGANIZATION_MODEL,
    data: {
      name: personalCompanyName(user?.email),
      slug: personalCompanySlug(userId),
      createdAt: new Date(),
    },
  });

  await adapter.create({
    model: MEMBER_MODEL,
    data: {
      organizationId: company.id,
      userId,
      role: CREATOR_ROLE,
      createdAt: new Date(),
    },
  });

  return company.id;
}

/**
 * Builds the configuration. Separate from `createAuth` so the migration
 * generator in `scripts/generate-auth-migration.mjs` can build the same
 * schema in Node against a throwaway SQLite file, without a Worker.
 */
export function authOptions(options: {
  database: unknown;
  baseURL: string;
  secret: string;
  /**
   * The transport CIMD uses to fetch a client's metadata document. Production
   * passes the Workers runtime's `fetch` (see `createAuth`); tests inject a
   * stub so the whole authorization request can be driven without the network.
   * The CIMD plugin chooses the URL; this only moves the bytes.
   */
  fetchClientMetadataResource?: ClientMetadataResourceFetch;
}) {
  // Everything public this server says about itself — the issuer, the
  // authorize, token and JWKS URLs, the `resource` in the protected-resource
  // document, and the audience stamped into every access token — is derived
  // from this one value, and this one value comes from the environment. No
  // origin is written down anywhere in `src/`: deploy the Worker and the
  // audience is the Worker's real URL; run it on localhost and it is
  // localhost. Checked here rather than left to fail later, because the
  // failure it prevents is the quiet kind — a token minted for the wrong
  // audience is refused by the resource server with a 401 that looks like a
  // client bug.
  const baseURL = normalizeBaseUrl(options.baseURL);
  const resource = `${baseURL}/mcp`;
  const fetchClientMetadataResource = createCimdFetch(
    options.fetchClientMetadataResource ?? fetch,
  );

  return {
    // Better Auth accepts a D1 binding directly: it recognises the
    // `prepare`/`batch`/`exec` shape and uses its own D1 SQLite dialect. D1
    // has no interactive transactions, so the adapter runs without them.
    database: options.database as never,
    baseURL,
    secret: options.secret,
    basePath: AUTH_BASE_PATH,

    // No outbound calls from the Worker. (This is the library default; it is
    // written out so nobody has to go and check.)
    telemetry: { enabled: false },

    emailAndPassword: {
      enabled: true,
      // No verification email: this server has nothing to send mail with, and
      // the step is about authorization, not deliverability. A real client
      // server turns this on.
      requireEmailVerification: false,
      minPasswordLength: 10,
    },

    plugins: [
      // Signs the access tokens the MCP endpoint verifies, and publishes the
      // JWKS they are verified against. Without it the OAuth provider issues
      // opaque tokens that need a database round trip to introspect.
      jwt(),

      // Companies and roles. `CREATOR_ROLE` is explained above.
      organization({ creatorRole: CREATOR_ROLE }),

      // The OAuth 2.1 authorization server, configured for MCP.
      mcp({
        loginPage: "/login",
        consentPage: "/consent",
        // RFC 8707/9728: tokens are audience-bound to this exact URL, and it
        // is published as `resource` in the protected-resource metadata.
        resource,
        scopes: [MCP_SCOPE],
        // Claude and ChatGPT both register themselves when a user first
        // connects. Client ID Metadata Documents are the 2026-07-28 spec's
        // preferred registration (the `cimd()` plugin below), and Dynamic
        // Client Registration stays on as the fallback the spec still allows
        // for clients that have not moved to CIMD. Both are advertised in the
        // authorization-server metadata, so a client picks its preferred one.
        allowDynamicClientRegistration: true,
        clientRegistrationDefaultApplicationType: "infer",
        // ...and without making the client prove who it is first. MCP's
        // registration step happens before anybody has signed in, so there is
        // no credential to present: Better Auth refuses registration outright
        // unless this is on ("Authentication required for client
        // registration"). It does mean the registration endpoint is open,
        // which is what the spec's DCR flow is — step 16 is where rate limits
        // and client pruning belong.
        allowUnauthenticatedClientRegistration: true,
        // How the company reaches the MCP endpoint: as a signed claim, not as
        // something the caller asserts. Registered as a claims extension
        // rather than through `customAccessTokenClaims` because an extension
        // is handed the request context, and with it the adapter — so this
        // reads the membership table through the library instead of raw SQL.
        extensions: [
          {
            claims: {
              accessToken: async (input: OAuthClaimExtensionInput) => {
                const user = input.user;
                if (!user) return {};

                const membership = await findMembership(
                  input.ctx.context.adapter,
                  user.id,
                );
                if (membership === null) return {};

                return {
                  org_id: membership.organizationId,
                  org_role: membership.role,
                };
              },
            },
          },
        ],
      }),

      // Client ID Metadata Documents: the client's `client_id` is an HTTPS URL
      // to its own metadata, which this server fetches and validates on the
      // connection. `mcp-2026-07-28` pins the requirements MCP's spec adds to
      // CIMD draft-00 — `client_name` and `redirect_uris` are required — and
      // the plugin advertises `client_id_metadata_document_supported: true` in
      // the authorization-server metadata. The diagnostic wrapper uses the
      // runtime's fetch and never follows redirects.
      cimd({
        fetchClientMetadataResource,
        metadataProfile: "mcp-2026-07-28",
      }),
    ],

    databaseHooks: {
      session: {
        create: {
          // Runs for every new session, including the one an OAuth
          // authorization request signs in. If the user has no company yet,
          // this creates their personal one and makes them its owner, so
          // "signed in" and "has a company" are the same state.
          before: async (
            session: { userId: string },
            context: GenericEndpointContext | null,
          ) => {
            if (context === null) return;

            const organizationId = await ensurePersonalCompany(
              context.context.adapter,
              session.userId,
            );

            return { data: { ...session, activeOrganizationId: organizationId } };
          },
        },
      },
    },
  };
}

/** The one Better Auth instance for a request. */
export function createAuth(env: AuthEnv) {
  return betterAuth(
    authOptions({
      database: env.AUTH_DB,
      baseURL: env.BETTER_AUTH_URL,
      secret: env.BETTER_AUTH_SECRET,
    }),
  );
}

export type Auth = ReturnType<typeof createAuth>;
