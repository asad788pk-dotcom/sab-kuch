'use client';
import { io, type Socket } from 'socket.io-client';
import { WS_NAMESPACE, type ClientToServerEvents, type ServerToClientEvents } from '@sab/shared';

let socket: Socket<ServerToClientEvents, ClientToServerEvents> | null = null;

/** One typed socket per tab. Rooms (store:{id}, admin:city:{id}) are joined server-side from the JWT. */
export function getSocket(token: string) {
  if (!socket) {
    const url = (process.env.NEXT_PUBLIC_WS_URL ?? 'http://localhost:4000') + WS_NAMESPACE;
    socket = io(url, { auth: { token }, transports: ['websocket'] });
  }
  return socket;
}
