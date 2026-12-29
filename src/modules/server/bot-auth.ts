import { authenticateBotToken, type BotTokenAuthContext } from '../store/bot-token-store';
import type { TaskDatabase } from '../store/sqlite-store';
import { getDefaultTaskDatabase } from './default-handlers';

export type BotTokenResolution =
  | { kind: 'none' }
  | { kind: 'ok'; auth: BotTokenAuthContext }
  | { kind: 'invalid'; status: number; body: Record<string, unknown> };

export function extractBotTokenSecret(request: Request): string | null {
  const authHeader = request.headers.get('authorization');
  if (authHeader) {
    const m = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
    if (m && m[1]) return m[1].trim();
  }
  const custom = request.headers.get('x-bot-token');
  if (custom && custom.trim()) return custom.trim();
  return null;
}

export function resolveBotTokenFromRequest(request: Request, db?: TaskDatabase): BotTokenResolution {
  const secret = extractBotTokenSecret(request);
  if (!secret) return { kind: 'none' };
  const auth = authenticateBotToken(db ?? getDefaultTaskDatabase(), secret);
  if (!auth) return { kind: 'invalid', status: 401, body: { error: 'unauthenticated' } };
  return { kind: 'ok', auth };
}
