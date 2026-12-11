"use client";

import { io, type Socket } from "socket.io-client";
import type { Ack } from "./types";

let socket: Socket | null = null;

/**
 * One shared connection per tab, created lazily on the client. It always talks to the server that served
 * the page (same origin), so it works on localhost and on any deployed domain or port without config.
 */
export function getSocket(): Socket {
  if (!socket) {
    socket = io(window.location.origin, { autoConnect: true, transports: ["websocket", "polling"] });
  }
  return socket;
}

/** Emit with an acknowledgement, as a promise. Rejects on timeout. */
export function request<T = object>(event: string, payload?: unknown, timeoutMs = 8000): Promise<Ack<T>> {
  const s = getSocket();
  return new Promise((resolve, reject) => {
    s.timeout(timeoutMs).emit(event, payload, (err: Error | null, res: Ack<T>) => {
      if (err) reject(new Error("The server didn't respond. Check your connection."));
      else resolve(res);
    });
  });
}
