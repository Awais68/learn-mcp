import type { RequestDatabase } from "./client.ts";

export type CompanySettings = {
  currency: string;
  fiscalYearStart: number;
  salesThreshold: string;
};

export type CompanySettingsPatch = {
  currency?: string;
  fiscalYearStart?: number;
  salesThreshold?: number;
};

const DEFAULT_SETTINGS: CompanySettings = {
  currency: "USD",
  fiscalYearStart: 1,
  salesThreshold: "0.00",
};

export async function getCompanySettings(
  db: RequestDatabase,
  orgId: string,
): Promise<CompanySettings> {
  return db.forTenant(orgId, async (tenantDb) => {
    const result = await tenantDb.query<{
      currency: string;
      fiscal_year_start: number;
      sales_threshold: string;
    }>(
      `SELECT currency, fiscal_year_start, sales_threshold::text AS sales_threshold
         FROM public.company_settings
        WHERE org_id = $1`,
      [orgId],
    );
    if (result.rows[0]) {
      const row = result.rows[0];
      return {
        currency: row.currency,
        fiscalYearStart: row.fiscal_year_start,
        salesThreshold: row.sales_threshold,
      };
    }

    await tenantDb.query(
      `INSERT INTO public.company_settings (org_id) VALUES ($1)
       ON CONFLICT (org_id) DO NOTHING`,
      [orgId],
    );
    return DEFAULT_SETTINGS;
  });
}

export async function saveCompanySettings(
  db: RequestDatabase,
  orgId: string,
  patch: CompanySettingsPatch,
): Promise<void> {
  await db.forTenant(orgId, async (tenantDb) => {
    const current = await tenantDb.query<{
      currency: string;
      fiscal_year_start: number;
      sales_threshold: string;
    }>(
      `SELECT currency, fiscal_year_start, sales_threshold::text AS sales_threshold
         FROM public.company_settings
        WHERE org_id = $1`,
      [orgId],
    );
    const row = current.rows[0];
    const next = {
      currency: patch.currency ?? row?.currency ?? DEFAULT_SETTINGS.currency,
      fiscalYearStart: patch.fiscalYearStart ?? row?.fiscal_year_start ?? DEFAULT_SETTINGS.fiscalYearStart,
      salesThreshold: patch.salesThreshold?.toFixed(2) ?? row?.sales_threshold ?? DEFAULT_SETTINGS.salesThreshold,
    };
    await tenantDb.query(
      `INSERT INTO public.company_settings
         (org_id, currency, fiscal_year_start, sales_threshold, updated_at)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (org_id) DO UPDATE SET
         currency = EXCLUDED.currency,
         fiscal_year_start = EXCLUDED.fiscal_year_start,
         sales_threshold = EXCLUDED.sales_threshold,
         updated_at = now()`,
      [orgId, next.currency, next.fiscalYearStart, next.salesThreshold],
    );
  });
}
