import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket, MessageBody, OnGatewayConnection, SubscribeMessage, WebSocketGateway, WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { WS_NAMESPACE, type ClientToServerEvents, type ServerToClientEvents } from '@sab/shared';
import type { AuthUser } from '../../common/auth/auth.types';
import { corsOrigins } from '../../config/env';
import { securityEvent } from '../../common/security/security-log';
import { userStatus } from '../../common/auth/active-users';
import { can } from '../../common/auth/permissions';
import { DatabaseService } from '../../database/database.service';
import { DispatchService } from '../dispatch/dispatch.service';
import { RidersService } from '../riders/riders.service';

const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const validPoint = (p: { lat?: unknown; lng?: unknown } | undefined) =>
  !!p && typeof p.lat === 'number' && typeof p.lng === 'number' && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;

type S = Socket<ClientToServerEvents, ServerToClientEvents, {}, { user: AuthUser }>;

/**
 * Socket.IO gateway. Clients connect with `auth: { token: <JWT> }`.
 * Scale-out: put @socket.io/redis-adapter on the server (see main.ts) so any API pod
 * can emit to any room.
 */
@WebSocketGateway({ namespace: WS_NAMESPACE, cors: { origin: corsOrigins.length ? corsOrigins : true } })
export class RealtimeGateway implements OnGatewayConnection {
  private log = new Logger(RealtimeGateway.name);
  @WebSocketServer() server: Server<ClientToServerEvents, ServerToClientEvents>;

  constructor(
    private jwt: JwtService,
    private db: DatabaseService,
    private riders: RidersService,
    private dispatch: DispatchService,
  ) {}

  async handleConnection(client: S) {
    try {
      const user = this.jwt.verify<AuthUser>(String(client.handshake.auth?.token ?? ''), { algorithms: ['HS256'] });
      const st = await userStatus(this.db, user.sub);
      if (!st.active || (user.amr === 'mfa' && st.role !== user.role)) throw new Error('inactive');
      client.data.user = user;
      await client.join(`user:${user.sub}`);
      for (const id of user.storeIds ?? []) await client.join(`store:${id}`);
      if (user.riderId) await client.join(`rider:${user.riderId}`);
      if (can(user, 'dashboard.view') && user.cityId) await client.join(`admin:city:${user.cityId}`);
    } catch (e) {
      if (client.handshake.auth?.token) securityEvent('socket.bad_token', client.handshake.address, (e as Error)?.message?.slice(0, 40));
      client.disconnect(true);
    }
  }

  /** Join an order room for live tracking, only if the caller is party to the order. */
  @SubscribeMessage('order.subscribe')
  async subscribeOrder(@ConnectedSocket() c: S, @MessageBody() p: { orderId: string }) {
    const u = c.data.user;
    if (!isUuid(p?.orderId)) return { ok: false };
    const o = await this.db.one(
      `SELECT o.id FROM orders o LEFT JOIN riders r ON r.id = o.rider_id
       WHERE o.id = $1 AND (o.customer_id = $2 OR r.user_id = $2 OR o.store_id = ANY($3::uuid[]) OR $4)`,
      [p.orderId, u.sub, u.storeIds ?? [], can(u, 'orders.view')],
    );
    if (!o) return { ok: false };
    await c.join(`order:${p.orderId}`);
    return { ok: true };
  }

  @SubscribeMessage('order.unsubscribe')
  async unsubscribeOrder(@ConnectedSocket() c: S, @MessageBody() p: { orderId: string }) {
    await c.leave(`order:${p.orderId}`);
  }

  /** Rider GPS ping, every ~5 s while online, every ~3 s on a job. */
  @SubscribeMessage('rider.location')
  async riderLocation(@ConnectedSocket() c: S, @MessageBody() p: { lat: number; lng: number; heading?: number; orderId?: string | null }) {
    const riderId = c.data.user.riderId;
    if (!riderId || !validPoint(p)) return;
    // The app sends orderId: null while the rider has no job (waiting for offers); that point must still count,
    // or dispatch never finds an idle rider.
    if (p.orderId != null && !isUuid(p.orderId)) return;
    const activeOrderId = await this.riders.updateLocation(riderId, p.lat, p.lng, p.orderId ?? undefined);
    if (activeOrderId) {
      this.server.to(`order:${activeOrderId}`).emit('order.rider_location', {
        orderId: activeOrderId, lat: p.lat, lng: p.lng, heading: p.heading, at: new Date().toISOString(),
      });
    }
  }

  @SubscribeMessage('rider.online')
  async riderOnline(@ConnectedSocket() c: S, @MessageBody() p: { online: boolean }) {
    if (c.data.user.riderId && typeof p?.online === 'boolean') await this.riders.setOnline(c.data.user.riderId, p.online);
  }

  @SubscribeMessage('dispatch.respond')
  async dispatchRespond(@ConnectedSocket() c: S, @MessageBody() p: { offerId: string; accept: boolean }) {
    const riderId = c.data.user.riderId;
    if (!riderId) return { ok: false, error: 'not_a_rider' };
    if (!isUuid(p?.offerId) || typeof p.accept !== 'boolean') return { ok: false, error: 'bad_request' };
    try {
      await this.dispatch.respondToOffer(riderId, p.offerId, p.accept);
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: e.message };
    }
  }

  @SubscribeMessage('rx.seen')
  async rxSeen(@ConnectedSocket() c: S, @MessageBody() p: { requestId: string }) {
    if (!isUuid(p?.requestId)) return;
    await this.db.query(
      `UPDATE prescription_broadcasts SET seen_at = COALESCE(seen_at, NOW())
       WHERE request_id = $1 AND store_id = ANY($2::uuid[])`,
      [p.requestId, c.data.user.storeIds ?? []],
    );
  }
}
