import { query } from '../db/database';

export class SettingsService {
  /**
   * Resolves settings for an outlet, falling back to tenant settings.
   */
  static resolveSettings(tenantId: string, outletId: string | null) {
    const settings = query(`
      SELECT key, value, type FROM settings
      WHERE (tenant_id = ? AND outlet_id = ?) OR (tenant_id = ? AND outlet_id IS NULL)
      ORDER BY CASE WHEN outlet_id IS NULL THEN 0 ELSE 1 END
    `, [tenantId, outletId, tenantId]) as any[];

    const settingsMap: Record<string, any> = {};
    for (const s of settings) {
      if (s.type === 'boolean') settingsMap[s.key] = s.value === 'true';
      else if (s.type === 'number') settingsMap[s.key] = Number(s.value);
      else if (s.type === 'json') {
        try {
          settingsMap[s.key] = JSON.parse(s.value);
        } catch {
          settingsMap[s.key] = s.value;
        }
      }
      else settingsMap[s.key] = s.value;
    }
    
    return settingsMap;
  }

  static getTaxAndServiceChargeRate(tenantId: string, outletId: string | null) {
    const settingsMap = this.resolveSettings(tenantId, outletId);
    const taxEnabled = settingsMap.tax_enabled ?? settingsMap.taxEnabled ?? true;
    const taxRateValue = settingsMap.tax_rate ?? settingsMap.taxRate ?? 11;
    const serviceRateValue = settingsMap.service_charge_rate ?? settingsMap.serviceCharge ?? 0;
    const serviceEnabled = settingsMap.service_charge_enabled
      ?? settingsMap.serviceChargeEnabled
      ?? Number(serviceRateValue) > 0;
    const taxRate = taxEnabled ? Number(taxRateValue) : 0;
    const scRate = serviceEnabled ? Number(serviceRateValue) : 0;
    return { taxRate, scRate };
  }
}
