'use client';
import { io, type Socket } from 'socket.io-client';
import { getSession } from './session';
import { WS_NAMESPACE, type ClientToServerEvents, type ServerToClientEvents } from '@sab/shared';

let socket: Socket<ServerToClientEvents, ClientToServerEvents> | null = null;

/** One typed socket per tab. Rooms (store:{id}, admin:city:{id}) are joined server-side from the JWT. */
export function getSocket(token: string) {
  if (!socket) {
    // "/" = the API sits behind this panel's own address (online test server gateway): same origin.
    const base = process.env.NEXT_PUBLIC_WS_URL ?? 'http://localhost:4000';
    const url = (base === '/' ? '' : base) + WS_NAMESPACE;
    // The token is read again on every (re)connect: a login token lasts minutes, and the panel refreshes it.
    socket = io(url, { auth: (cb) => cb({ token: getSession()?.accessToken ?? token }), transports: ['websocket'] });
  }
  return socket;
}
