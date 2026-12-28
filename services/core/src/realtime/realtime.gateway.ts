import { Inject, OnModuleInit } from '@nestjs/common';
import { ConnectedSocket, MessageBody, OnGatewayConnection, OnGatewayDisconnect, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { TripEvent } from '@njia/domain';
import { Server, Socket } from 'socket.io';
import { verifyJwt } from '../common/jwt.js';
import { AuthUser, Role } from '../common/auth.decorators.js';
import { ConfigService } from '../config/env.js';
import { DB } from '../db/db.js';
import type { Db } from '../db/db.js';

import { OutboxService } from '../outbox/outbox.service.js';

const room = (tripId: string) => `trip:${tripId}`;

/**
 * Real-time trip events. Clients authenticate with a token in the handshake
 * and may only join rooms for trips they are party to (or staff).
 */
@WebSocketGateway({ namespace: 'rt', cors: { origin: '*' } })
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit {
  @WebSocketServer()
  server!: Server;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly config: ConfigService,
    private readonly outbox: OutboxService,
  ) {}

  handleConnection(client: Socket): void {
    const token = client.handshake.auth?.token;
    const claims = typeof token === 'string' ? verifyJwt(token, this.config.get('JWT_SECRET')) : null;
    if (!claims || claims.typ !== 'access') {
      client.emit('njia:error', { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' });
      client.disconnect(true);
      return;
    }
    client.data.user = { userId: claims.sub, role: claims.role as Role, deviceId: claims.device_id } satisfies AuthUser;
  }

  handleDisconnect(_client: Socket): void {
    // Rooms are left automatically; nothing to clean up.
  }

  @SubscribeMessage('trip:subscribe')
  async onSubscribe(@ConnectedSocket() client: Socket, @MessageBody() body: { tripId?: string }): Promise<{ ok: boolean; code?: string }> {
    const user = client.data.user as AuthUser | undefined;
    const tripId = body?.tripId;
    if (!user || typeof tripId !== 'string') return { ok: false, code: 'BAD_REQUEST' };
    const res = await this.db.query<{ passenger_id: string; driver_id: string | null }>('select passenger_id, driver_id from trips where id = $1', [tripId]);
    if (!res.rowCount) return { ok: false, code: 'NOT_FOUND' };
    const t = res.rows[0];
    const staff = ['support', 'safety', 'admin', 'finance'].includes(user.role);
    if (!staff && user.userId !== t.passenger_id && user.userId !== t.driver_id) return { ok: false, code: 'FORBIDDEN' };
    void client.join(room(tripId));
    return { ok: true };
  }

  /** Pushes a committed trip event to everyone watching that trip. */
  push(event: TripEvent): void {
    this.server.to(room(event.tripId)).emit('trip:event', event);
  }

  onModuleInit(): void {
    this.outbox.messages.subscribe((m) => {
      if (m.topic === 'trip.event' || m.topic === 'trip.location') this.push(m.payload as TripEvent);
    });
  }
}
