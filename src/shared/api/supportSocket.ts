"use client";

type Action = "create" | "list" | "thread" | "reply" | "staff_list" | "staff_reply" | "staff_status";
type Issue = { loc: string[]; msg: string };
type Reply = { request_id: number; error?: string; data?: unknown; detail?: Issue[] };

export class SupportError extends Error {
  constructor(message: string, readonly detail: Issue[] = []) {
    super(message);
  }
}
type Channel = { socket: WebSocket; token: string; admin: boolean };

let active: Channel | undefined;
let sequence = 0;
const waiting = new Set<() => void>();
const pending = new Map<number, (reply: Reply) => void>();

export function supportReady(socket: WebSocket, token: string, admin: boolean) {
  active = { socket, token, admin };
  for (const send of waiting) send();
}

export function supportClosed(socket: WebSocket) {
  if (active?.socket !== socket) return;
  active = undefined;
  for (const [request_id, finish] of pending) {
    finish({ request_id, error: "Соединение прервано. Попробуйте ещё раз." });
  }
}

export function supportResponse(socket: WebSocket, reply: Reply) {
  if (active?.socket === socket) pending.get(reply.request_id)?.(reply);
}

export function supportRequest<T>(support: Action, token: string, data: object = {}, feedback_id?: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const request_id = ++sequence;
    let timer: number;
    function finish(reply: Reply) {
      window.clearTimeout(timer);
      waiting.delete(send);
      pending.delete(request_id);
      if (reply.error) reject(new SupportError(reply.error, reply.detail));
      else resolve(reply.data as T);
    }
    function timeout() {
      finish({ request_id, error: "Нет ответа от поддержки. Попробуйте ещё раз." });
    }
    function send() {
      if (!active || active.token !== token || active.admin !== support.startsWith("staff_")) return;
      waiting.delete(send);
      window.clearTimeout(timer);
      timer = window.setTimeout(timeout, 30000);
      pending.set(request_id, finish);
      try {
        active.socket.send(JSON.stringify({ support, request_id, data, feedback_id }));
      } catch {
        timeout();
      }
    }
    timer = window.setTimeout(timeout, 10000);
    waiting.add(send);
    send();
  });
}
