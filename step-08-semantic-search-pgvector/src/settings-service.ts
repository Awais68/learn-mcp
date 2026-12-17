import { tenantKey, type TenantContext } from "./tenant.ts";
import type { CompanySettings, CompanySettingsPatch } from "./db/settings.ts";

export interface SettingsCache {
  get<T>(key: string, type: "json"): Promise<T | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export async function readSettings(
  ctx: TenantContext,
  cache: SettingsCache,
  load: (orgId: string) => Promise<CompanySettings>,
): Promise<CompanySettings> {
  const key = tenantKey(ctx, "settings");
  const cached = await cache.get<CompanySettings>(key, "json");
  if (cached) return cached;
  const settings = await load(ctx.orgId);
  await cache.put(key, JSON.stringify(settings));
  return settings;
}

export async function writeSettings(
  ctx: TenantContext,
  cache: SettingsCache,
  patch: CompanySettingsPatch,
  save: (orgId: string, patch: CompanySettingsPatch) => Promise<void>,
): Promise<void> {
  await save(ctx.orgId, patch);
  await cache.delete(tenantKey(ctx, "settings"));
}
