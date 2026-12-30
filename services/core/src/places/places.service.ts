import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AuthUser } from '../common/auth.decorators.js';
import { conflict, notFound } from '../common/errors.js';
import { newId } from '../common/ids.js';
import { DB } from '../db/db.js';
import type { Db } from '../db/db.js';

export const SavePlaceSchema = z.object({
  name: z.string().trim().min(1, 'Give the place a name.').max(40),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  stageId: z.string().max(60).optional(),
});
export type SavePlaceBody = z.infer<typeof SavePlaceSchema>;

interface PlaceRow {
  id: string;
  name: string;
  lat: number;
  lng: number;
  stage_id: string | null;
  stage_name: string | null;
}

/** A passenger's saved places: "Home", "Work", "Mum's". Capped at ten. */
export const MAX_SAVED_PLACES = 10;

@Injectable()
export class PlacesService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async list(passenger: AuthUser): Promise<Record<string, unknown>[]> {
    const rows = (
      await this.db.query<PlaceRow>(
        `select p.id, p.name, p.lat, p.lng, p.stage_id, s.name as stage_name
           from saved_places p left join stages s on s.id = p.stage_id
          where p.passenger_id = $1 order by p.created_at desc`,
        [passenger.userId],
      )
    ).rows;
    return rows.map((r) => ({ id: r.id, name: r.name, lat: r.lat, lng: r.lng, stageId: r.stage_id, stageName: r.stage_name }));
  }

  async save(passenger: AuthUser, body: SavePlaceBody): Promise<Record<string, unknown>> {
    const count = (await this.db.query<{ n: string }>('select count(*)::text as n from saved_places where passenger_id = $1', [passenger.userId])).rows[0];
    if (Number(count?.n ?? 0) >= MAX_SAVED_PLACES) {
      throw conflict('TOO_MANY_PLACES', `At most ${MAX_SAVED_PLACES} saved places. Remove one first.`);
    }
    if (body.stageId) {
      const stage = (await this.db.query<{ id: string }>('select id from stages where id = $1', [body.stageId])).rows[0];
      if (!stage) throw notFound('Stage');
    }
    const id = newId('place');
    await this.db.query('insert into saved_places (id, passenger_id, name, lat, lng, stage_id) values ($1,$2,$3,$4,$5,$6)', [
      id,
      passenger.userId,
      body.name,
      body.lat,
      body.lng,
      body.stageId ?? null,
    ]);
    return { id, ...body };
  }

  async remove(passenger: AuthUser, placeId: string): Promise<void> {
    const res = await this.db.query('delete from saved_places where id = $1 and passenger_id = $2', [placeId, passenger.userId]);
    if (!res.rowCount) throw notFound('Place');
  }
}
