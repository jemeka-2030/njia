import { Inject, OnModuleInit } from '@nestjs/common';
import { OnGatewayInit, ConnectedSocket, MessageBody, OnGatewayConnection, OnGatewayDisconnect, SubscribeMessage, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import { TripEvent } from '@njia/domain';
import { Namespace, Server, Socket } from 'socket.io';
import { verifyJwt } from '../common/jwt.js';
import { AuthUser, Role } from '../common/auth.decorators.js';
import { ConfigService } from '../config/env.js';
import { DB } from '../db/db.js';
import type { Db } from '../db/db.js';

import { OutboxService } from '../outbox/outbox.service.js';

const room = (tripId: string) => `trip:${tripId}`;

/**
 * Real-time trip events. Clients authenticate with a token in the handshake:
 * a client without a valid access token never connects at all, so none of its
 * messages can reach a handler. They may only join rooms for trips they are
 * party to (or staff).
 */
@WebSocketGateway({ namespace: 'rt', cors: { origin: '*' } })
export class RealtimeGateway implements OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit, OnModuleInit {
  @WebSocketServer()
  server!: Server;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly config: ConfigService,
    private readonly outbox: OutboxService,
  ) {}

  /**
   * Nest hands a gateway its namespace, not the Socket.IO server that owns it.
   * Connection-level middleware runs before any of a client's messages can be
   * handled — `handleConnection` alone would not hold them back.
   */
  afterInit(server: Server): void {
    const namespace = server as unknown as Namespace;
    namespace.use((client, next) => {
      const user = this.userOf(client);
      if (!user) {
        const err = new Error('Sign in to continue.') as Error & { data?: { code: string } };
        err.data = { code: 'UNAUTHENTICATED' };
        next(err);
        return;
      }
      client.data.user = user;
      next();
    });
    // The default namespace has no handlers; refuse it rather than hold sockets open.
    namespace.server.sockets.use((_client, next) => next(new Error('UNKNOWN_NAMESPACE')));
  }

  /** The signed-in user behind a handshake's token, or null. */
  private userOf(client: Socket): AuthUser | null {
    const token = client.handshake.auth?.token;
    const claims = typeof token === 'string' ? verifyJwt(token, this.config.get('JWT_SECRET')) : null;
    if (!claims || claims.typ !== 'access') return null;
    return { userId: claims.sub, role: claims.role as Role, deviceId: claims.device_id };
  }

  handleConnection(client: Socket): void {
    // The handshake middleware already refused everyone else; this is the
    // second lock, should a gateway ever be added without it.
    if (!client.data.user) client.disconnect(true);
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
