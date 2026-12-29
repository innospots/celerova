import { DEFAULT_ACTOR_ID } from '../store/migrations';
import type { HandlerResult } from './task-handlers';

export const SESSION_COOKIE_NAME = 'pactor_demo_session';

const SESSION_ACTOR_BY_TOKEN: Record<string, string> = {
  admin: 'u-1',
};

export function parseCookieHeader(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (!key || key in out) continue;
    const rawVal = part.slice(idx + 1).trim().replace(/^"|"$/g, '');
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

export function resolveRequestActorId(
  request: Request,
  mode: 'session-or-default' | 'session-required',
  defaultActorId?: string,
): { ok: true; actorId: string } | { ok: false; result: HandlerResult } {
  const sessionToken = parseCookieHeader(request.headers.get('cookie'))[SESSION_COOKIE_NAME];
  if (sessionToken) {
    const actorId = SESSION_ACTOR_BY_TOKEN[sessionToken];
    if (actorId) return { ok: true, actorId };
    return { ok: false, result: { status: 401, body: { error: 'unauthenticated' } } };
  }
  if (mode === 'session-required') {
    return { ok: false, result: { status: 401, body: { error: 'unauthenticated' } } };
  }
  return { ok: true, actorId: process.env.TASK_ACTOR_ID || defaultActorId || DEFAULT_ACTOR_ID };
}
