import { z } from "zod";

/** Keeps membership results small enough for a model's context. */
export const MAX_MEMBERS = 50;

/** The company is selected by the verified token, never by tool arguments. */
export const listCompanyMembersInput = z.object({
  limit: z
    .number()
    .int()
    .min(1)
    .max(MAX_MEMBERS)
    .default(MAX_MEMBERS)
    .describe(
      `How many members to return, 1 to ${MAX_MEMBERS}. Defaults to ` +
        `${MAX_MEMBERS}, which is every member of a company this size.`,
    ),
});

export const emptyToolInput = z.object({});

export const updateCompanySettingsInput = z
  .object({
    currency: z.string().regex(/^[A-Z]{3}$/).optional(),
    fiscalYearStart: z.number().int().min(1).max(12).optional(),
    salesThreshold: z.number().finite().min(0).max(1_000_000_000).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "Provide at least one setting to update.");

export const inviteMemberInput = z.object({
  email: z.string().trim().email().max(320),
  role: z.enum(["member", "admin"]).default("member"),
});

export const removeMemberInput = z.strictObject({
  email: z.string().trim().email().max(320).describe("The email address of the member to remove."),
});

export const companySettingsOutput = z.object({
  currency: z.string(),
  fiscalYearStart: z.number().int(),
  salesThreshold: z.string(),
});
