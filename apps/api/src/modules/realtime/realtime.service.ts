import { Injectable } from '@nestjs/common';
import type { Server } from 'socket.io';
import type { ServerToClientEvents } from '@sab/shared';

/**
 * Typed emitter used by domain services. Decoupled from the gateway so that
 * services don't depend on socket handlers (avoids circular DI).
 * main.ts calls attach() once the gateway server exists.
 */
@Injectable()
export class RealtimeService {
  private server?: Server;

  attach(server: Server) {
    this.server = server;
  }

  emit<E extends keyof ServerToClientEvents>(room: string | string[], event: E, ...args: Parameters<ServerToClientEvents[E]>) {
    this.server?.to(room).emit(event, ...(args as any[]));
  }

  /** Close every live connection of this user (their login was closed). */
  disconnectUser(userId: string) {
    this.server?.in(`user:${userId}`).disconnectSockets(true);
  }

  toUser<E extends keyof ServerToClientEvents>(userId: string, e: E, ...a: Parameters<ServerToClientEvents[E]>) {
    this.emit(`user:${userId}`, e, ...a);
  }
  toStore<E extends keyof ServerToClientEvents>(storeId: string, e: E, ...a: Parameters<ServerToClientEvents[E]>) {
    this.emit(`store:${storeId}`, e, ...a);
  }
  toRider<E extends keyof ServerToClientEvents>(riderId: string, e: E, ...a: Parameters<ServerToClientEvents[E]>) {
    this.emit(`rider:${riderId}`, e, ...a);
  }
  toOrder<E extends keyof ServerToClientEvents>(orderId: string, e: E, ...a: Parameters<ServerToClientEvents[E]>) {
    this.emit(`order:${orderId}`, e, ...a);
  }
}
