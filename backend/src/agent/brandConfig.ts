import { db } from '../db/client';
import { BrandConfig, DEFAULT_BRAND_CONFIG } from './gemini';

const cache = new Map<string, BrandConfig>();

export async function getBrandConfig(brandId: string): Promise<BrandConfig> {
  if (!brandId) return DEFAULT_BRAND_CONFIG;

  // Return from cache if available
  if (cache.has(brandId)) return cache.get(brandId)!;

  try {
    const result = await db.query(
      `SELECT tone, allowed_actions, languages, brand_note FROM brand_configs WHERE brand_id = $1`,
      [brandId]
    );

    if (result.rows.length === 0) return DEFAULT_BRAND_CONFIG;

    const row = result.rows[0];
    const cfg: BrandConfig = {
      tone: row.tone,
      allowed_actions: row.allowed_actions,
      languages: row.languages,
      brand_note: row.brand_note,
    };

    cache.set(brandId, cfg);
    return cfg;
  } catch {
    return DEFAULT_BRAND_CONFIG;
  }
}
