import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { ConversationStore, type ChatMessage } from '@pactor-app/chat';

export interface PlanChatSession {
  id: string;
  title: string;
  store: ConversationStore;
  autoTitle: boolean;
}

interface StoredSession {
  id: string;
  title: string;
  autoTitle: boolean;
  messages: ChatMessage[];
}

interface StoredScope {
  activeId: string;
  model: string;
  updatedAt: number;
  sessions: StoredSession[];
}

interface StoragePayload {
  scopes: Record<string, StoredScope>;
}

const SESSIONS_STORAGE_KEY = 'celerova:plan-chat-sessions:v1';
const FLAGS_STORAGE_KEY = 'celerova:plan-chat-flags:v1';

let cache: StoragePayload | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
const liveStores = new Map<string, ConversationStore>();

function newSession(title = '新会话'): PlanChatSession {
  const id = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return { id, title, store: new ConversationStore(), autoTitle: true };
}

function readPayload(): StoragePayload {
  if (cache) return cache;
  let parsed: StoragePayload = { scopes: {} };
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(SESSIONS_STORAGE_KEY) : null;
    if (raw) {
      const data = JSON.parse(raw) as Partial<StoragePayload>;
      if (data && typeof data === 'object' && data.scopes && typeof data.scopes === 'object') {
        parsed = { scopes: data.scopes };
      }
    }
  } catch {
    parsed = { scopes: {} };
  }
  cache = parsed;
  return cache;
}

export function flushChatStorage(): void {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (!cache) return;
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(cache));
    }
  } catch {
    // localStorage quota exceeded or unavailable: in-memory cache still serves SPA navigation
  }
}

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => flushChatStorage(), 150);
}

function cleanMessagesForStorage(messages: readonly ChatMessage[]): ChatMessage[] {
  const plain = JSON.parse(JSON.stringify(messages.slice(-80))) as Array<Record<string, unknown>>;
  for (const m of plain) {
    if (m.status === 'streaming' || m.status === 'pending') m.status = 'completed';
    if (Array.isArray(m.parts)) {
      m.parts = (m.parts as Array<Record<string, unknown>>).map((p) =>
        p.status === 'streaming' || p.status === 'pending' ? { ...p, status: 'ready' } : p,
      );
    }
  }
  return plain as unknown as ChatMessage[];
}

function sessionFromStored(stored: StoredSession): PlanChatSession {
  let store = liveStores.get(stored.id);
  if (!store) {
    store = new ConversationStore();
    const messages = cleanMessagesForStorage(Array.isArray(stored.messages) ? stored.messages : []);
    for (const m of messages) store.appendMessage(m);
    liveStores.set(stored.id, store);
  }
  return { id: stored.id, title: stored.title || '新会话', store, autoTitle: Boolean(stored.autoTitle) };
}

export function loadScopeChat(scopeKey: string): { sessions: PlanChatSession[]; activeId: string; model: string } {
  const scope = readPayload().scopes[scopeKey];
  if (scope && Array.isArray(scope.sessions) && scope.sessions.length > 0) {
    const sessions = scope.sessions.map(sessionFromStored);
    const activeId = sessions.some((s) => s.id === scope.activeId) ? scope.activeId : sessions[sessions.length - 1]!.id;
    return { sessions, activeId, model: scope.model || 'plan-standard' };
  }
  const first = newSession('新会话');
  return { sessions: [first], activeId: first.id, model: 'plan-standard' };
}

export function persistScopeChat(
  scopeKey: string,
  state: { sessions: readonly PlanChatSession[]; activeId: string; model: string },
): void {
  const payload = readPayload();
  const keptSessions = state.sessions.slice(-25);
  payload.scopes[scopeKey] = {
    activeId: state.activeId,
    model: state.model || 'plan-standard',
    updatedAt: Date.now(),
    sessions: keptSessions.map((s) => ({
      id: s.id,
      title: s.title,
      autoTitle: s.autoTitle,
      messages: cleanMessagesForStorage(s.store.getMessages()),
    })),
  };

  const scopeKeys = Object.keys(payload.scopes);
  if (scopeKeys.length > 20) {
    const ranked = scopeKeys.sort(
      (a, b) => (payload.scopes[b]?.updatedAt ?? 0) - (payload.scopes[a]?.updatedAt ?? 0),
    );
    for (const k of ranked.slice(20)) delete payload.scopes[k];
  }
  scheduleFlush();
}

function readFlags(): Record<string, boolean> {
  try {
    const raw = typeof window !== 'undefined' ? window.localStorage.getItem(FLAGS_STORAGE_KEY) : null;
    if (raw) {
      const data = JSON.parse(raw) as unknown;
      if (data && typeof data === 'object' && !Array.isArray(data)) return data as Record<string, boolean>;
    }
  } catch {
    // ignore malformed flag storage
  }
  return {};
}

export function loadChatUiFlag(key: string, fallback: boolean): boolean {
  const flags = readFlags();
  return typeof flags[key] === 'boolean' ? flags[key] : fallback;
}

export function saveChatUiFlag(key: string, value: boolean): void {
  const flags = { ...readFlags(), [key]: value };
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(FLAGS_STORAGE_KEY, JSON.stringify(flags));
    }
  } catch {
    // ignore storage write failure
  }
}

export function useChatOpenFlag(key: string, defaultValue: boolean): [boolean, Dispatch<SetStateAction<boolean>>] {
  const [open, setOpen] = useState<boolean>(() => loadChatUiFlag(key, defaultValue));
  useEffect(() => {
    saveChatUiFlag(key, open);
  }, [key, open]);
  return [open, setOpen];
}

export function resetChatSessionStorageForTests(): void {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  cache = null;
  liveStores.clear();
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem(SESSIONS_STORAGE_KEY);
      window.localStorage.removeItem(FLAGS_STORAGE_KEY);
    }
  } catch {
    // ignore storage reset failure
  }
}
