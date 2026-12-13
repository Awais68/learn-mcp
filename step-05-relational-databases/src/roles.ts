/**
 * What a role is allowed to do.
 *
 * One small file, and one rule in it, because the alternative is a role
 * string compared inline at each call site — and the day a fifth tool is
 * added, one of those comparisons is written slightly differently. Every
 * check in this server goes through a named function here, so "who may do
 * this" is a question with exactly one answer to read, review and change.
 *
 * ## The three roles
 *
 * Better Auth's organization plugin issues `owner` to whoever creates a
 * company, and `admin` and `member` to people invited later. The bootcamp
 * README describes two, `member` and `admin`; since a first sign-in creates
 * the user's personal company, `owner` is the role you hold yourself, so
 * this file treats `owner` as "admin and then some" rather than fighting the
 * library. The deviation is recorded in NOTES.md.
 *
 * ## Why the role is not read from the token
 *
 * The access token carries an `org_role` claim, and it is ignored here on
 * purpose. `src/tenant.ts` re-reads the membership row on every request and
 * the `Caller` it builds carries the database's role, so a demotion takes
 * effect on the person's very next call instead of whenever their token
 * happens to expire. These functions are therefore always asked about a role
 * that was true moments ago, not one that was true at sign-in.
 *
 * Steps 16 and 20 grow this into real permissions (per-tool, per-tier). It
 * stays this small until there is something to say.
 */

import type { Caller } from "./tenant.ts";

/** Better Auth's creator role: the person whose sign-in made the company. */
export const OWNER_ROLE = "owner";
/** Someone an owner has given administrative rights to. */
export const ADMIN_ROLE = "admin";
/** An ordinary rep: their own notes, and nothing about anybody else. */
export const MEMBER_ROLE = "member";

/**
 * The roles that may see who else is in the company.
 *
 * A Set rather than a union of string comparisons so that the answer to
 * "which roles are administrative?" is a value this server can also *show*
 * — the refusal message below lists it rather than hard-coding the names a
 * second time.
 */
const ADMIN_ROLES: ReadonlySet<string> = new Set([OWNER_ROLE, ADMIN_ROLE]);

/** True when this caller administers their company. */
export function isAdmin(caller: Caller): boolean {
  return ADMIN_ROLES.has(caller.role);
}

/**
 * The sentence a non-admin gets back.
 *
 * It names the caller's actual role and what would be needed, because the
 * model's next move depends on which it is: a `member` should stop and tell
 * the rep to ask an administrator, not retry the call with different
 * arguments. It does not hint at what the data would have been.
 */
export function adminOnlyMessage(caller: Caller, action: string): string {
  const allowed = [...ADMIN_ROLES].join(" or ");

  return (
    `You are a "${caller.role}" in this company, and ${action} is limited to ` +
    `its ${allowed}. Nothing was returned. Ask an administrator of your ` +
    `company to do it, or to change your role — do not retry this call.`
  );
}
