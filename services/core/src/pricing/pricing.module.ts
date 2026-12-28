import { Module } from '@nestjs/common';
import { DB } from '../db/db.js';
import type { Db } from '../db/db.js';

import { MapProvider, MockMapProvider } from './map.provider.js';
import { PricingController } from './pricing.controller.js';
import { PricingService } from './pricing.service.js';

/** Zones drive "destination area" staging on driver offers. Empty until seeded. */
export async function loadZones(db: Db): Promise<Array<{ name: string; lat: number; lng: number; radius_m: number }>> {
  try {
    const res = await db.query<{ name: string; lat: number; lng: number; radius_m: number }>('select name, lat, lng, radius_m from zones order by display_order');
    return res.rows;
  } catch {
    return [];
  }
}

@Module({
  controllers: [PricingController],
  providers: [
    PricingService,
    { provide: MapProvider, inject: [DB], useFactory: async (db: Db) => new MockMapProvider(await loadZones(db)) },
  ],
  exports: [PricingService, MapProvider],
})
export class PricingModule {}
