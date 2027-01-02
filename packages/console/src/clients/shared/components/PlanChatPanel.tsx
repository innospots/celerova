'use client';

import { Button, Icon, Select } from '@pactor-app/ui/components';
import { IconButton } from '@pactor-app/ui/ui';
import { Registry } from '@pactor-app/core';
import {
  CHAT_DENIED_TYPE,
  ChatDenied,
  Composer,
  ConversationStore,
  MessageBubble,
  createChatRuntime,
  runChatTurn,
  runRegenerateTurn,
  useChatAutoScroll,
  type ChatContextItem,
  type ChatContextSource,
  type ChatSuggestion,
} from '@pactor-app/chat';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import type { FieldsFetcher } from '../models/field-dictionary-utils'
import { flushChatStorage, loadScopeChat, persistScopeChat, type PlanChatSession } from '../models/chat-session-store'
import { PLAN_CHAT_MODELS, PLAN_INLINE_CARD_TYPE, createPlanPreviewTransport, type PlanChatResultData } from '../models/plan-chat'
import { PlanCardConfirmContext, PlanInlinePreviewCard, type PlanConfirmInput } from './PlanInlinePreviewCard'

function sessionTitleFromText(text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > 12 ? `${clean.slice(0, 12)}…` : clean || '新会话';
}

function messageContentLength(parts: Array<Record<string, unknown>> | undefined): number {
  if (!parts) return 0;
  let total = parts.length * 64;
  for (const p of parts) {
    if (typeof p.content === 'string') total += p.content.length;
    else total += 24;
  }
  return total;
}

export function PlanChatPanel(props: {
  title: string;
  greeting: string;
  subtitle?: string;
  suggestions: ChatSuggestion[];
  contexts: ChatContextSource[];
  fetcher: FieldsFetcher;
  getProjectId: () => string | null;
  resolveProjectMeta: (data: PlanChatResultData) => { projectId: string; projectName: string };
  planTestId: string;
  onConfirm: (payload: PlanConfirmInput) => Promise<boolean>;
  onNewSessionNotice?: () => void;
  onClose?: () => void;
  storageKey?: string;
}) {
  const storageKey = props.storageKey ?? 'default';
  const initialRef = useRef<ReturnType<typeof loadScopeChat> | null>(null);
  if (!initialRef.current) initialRef.current = loadScopeChat(storageKey);

  const [chatState, setChatState] = useState(() => ({
    sessions: initialRef.current!.sessions,
    activeId: initialRef.current!.activeId,
  }));
  const activeSession: PlanChatSession =
    chatState.sessions.find((s) => s.id === chatState.activeId) ?? chatState.sessions[0]!;
  const store = activeSession.store;
  const subscribe = useCallback((listener: () => void) => store.subscribe(listener), [store]);
  const getSnapshot = useCallback(() => store.getMessages(), [store]);
  const messages = useSyncExternalStore(subscribe, getSnapshot);

  const [chatModel, setChatModel] = useState(() => initialRef.current!.model);
  const [contextChips, setContextChips] = useState<ChatContextItem[]>([]);
  const [scrollSignal, setScrollSignal] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  const persistSnapshotRef = useRef({ sessions: chatState.sessions, activeId: chatState.activeId, model: chatModel, storageKey });
  persistSnapshotRef.current = { sessions: chatState.sessions, activeId: chatState.activeId, model: chatModel, storageKey };
  const persistCurrent = useCallback(() => {
    const cur = persistSnapshotRef.current;
    persistScopeChat(cur.storageKey, { sessions: cur.sessions, activeId: cur.activeId, model: cur.model });
  }, []);
  useEffect(() => {
    persistCurrent();
  }, [chatState, chatModel, storageKey, persistCurrent]);
  useEffect(() => {
    const unsubscribe = store.subscribe(persistCurrent);
    return () => {
      unsubscribe();
      persistCurrent();
      flushChatStorage();
    };
  }, [store, persistCurrent]);

  const latestRef = useRef(props);
  latestRef.current = props;

  const transport = useMemo(
    () =>
      createPlanPreviewTransport({
        fetcher: props.fetcher,
        getProjectId: () => latestRef.current.getProjectId(),
        resolveProjectMeta: (data) => latestRef.current.resolveProjectMeta(data),
        planTestId: props.planTestId,
      }),
    [props.fetcher, props.planTestId],
  );

  const runtime = useMemo(() => {
    const registry = new Registry<unknown>('PlanChatInlineRegistry');
    registry.register(PLAN_INLINE_CARD_TYPE, PlanInlinePreviewCard);
    registry.register(CHAT_DENIED_TYPE, ChatDenied);
    return createChatRuntime({ safeRegistry: registry });
  }, []);

  const scope = useMemo(() => ({ conversation: { id: 'plan-chat' } }), []);
  const agent = useMemo(() => ({ name: '任务规划助手', icon: 'sparkles' }), []);

  const isStreaming = messages.some((m) => m.status === 'pending' || m.status === 'streaming');
  const lastMessage = messages[messages.length - 1];
  const lastContentLength = messageContentLength(
    lastMessage?.parts as Array<Record<string, unknown>> | undefined,
  );

  const { containerRef, isFollowing, newMessageCount, scrollToBottom } = useChatAutoScroll({
    messageCount: messages.length,
    lastContentLength,
    isStreaming,
    scrollSignal,
  });

  const handleSend = (text: string) => {
    if (!text.trim() || isStreaming) return;
    setChatState((prev) => ({
      ...prev,
      sessions: prev.sessions.map((s) =>
        s.id === prev.activeId && s.autoTitle ? { ...s, title: sessionTitleFromText(text), autoTitle: false } : s,
      ),
    }));
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setScrollSignal((n) => n + 1);
    void runChatTurn(
      store,
      transport,
      {
        text,
        model: chatModel,
        ...(contextChips.length > 0 ? { contexts: contextChips } : {}),
      },
      { signal: controller.signal },
    ).finally(() => {
      if (abortRef.current === controller) abortRef.current = null;
    });
    if (contextChips.length > 0) setContextChips([]);
  };

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
  };

  const handleRegenerate = () => {
    if (isStreaming) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setScrollSignal((n) => n + 1);
    void runRegenerateTurn(store, transport, { signal: controller.signal }).finally(() => {
      if (abortRef.current === controller) abortRef.current = null;
    });
  };

  const handleNewSession = () => {
    handleStop();
    let seq = chatState.sessions.length + 1;
    while (chatState.sessions.some((s) => s.title === `新会话 ${seq}`)) seq += 1;
    const id = `sess-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const next: PlanChatSession = { id, title: `新会话 ${seq}`, store: new ConversationStore(), autoTitle: true };
    setChatState((prev) => {
      const kept = prev.sessions.slice(-24);
      return { sessions: [...kept, next], activeId: next.id };
    });
    setContextChips([]);
    setScrollSignal((n) => n + 1);
    props.onNewSessionNotice?.();
  };

  const switchSession = (id: string) => {
    if (id === chatState.activeId || !chatState.sessions.some((s) => s.id === id)) return;
    handleStop();
    setContextChips([]);
    setChatState((prev) => ({ ...prev, activeId: id }));
    setScrollSignal((n) => n + 1);
  };

  const sessionOptions = chatState.sessions.map((s) => ({ label: s.title, value: s.id }));
  const suggestionItems = (props.suggestions ?? []).map((s) =>
    typeof s === 'string' ? { label: s, prompt: s } : { label: s.label, prompt: s.prompt ?? s.label },
  );

  const regenerableMessageId =
    lastMessage?.role === 'assistant' && lastMessage.status === 'completed' ? lastMessage.id : undefined;
  const isEmpty = messages.length === 0;

  return (
    <PlanCardConfirmContext.Provider value={props.onConfirm}>
      <div className="plan-chat-panel pactor-chat-with-header">
        <header className="pactor-chat-workspace__header plan-chat-header">
          <div className="pactor-chat-workspace__title" title={props.title}>{props.title}</div>
          <div className="pactor-chat-workspace__header-right">
            <span className="plan-chat-history-select" data-testid="chat-history-select" title="切换历史会话">
              <Select
                size="small"
                options={sessionOptions}
                value={activeSession.id}
                allowClear={false}
                showSearch={sessionOptions.length > 6}
                onChange={(v) => switchSession(String(v))}
              />
            </span>
            <IconButton
              icon={<Icon name="plus" size={14} />}
              label="新会话"
              tooltip="新会话"
              variant="ghost"
              size="icon-xs"
              className="chat-header-clear-btn"
              onClick={handleNewSession}
            />
            {props.onClose ? (
              <IconButton
                icon={<Icon name="x" size={14} />}
                label="关闭对话"
                tooltip="关闭 AI 对话"
                variant="ghost"
                size="icon-xs"
                className="chat-header-clear-btn"
                onClick={props.onClose}
              />
            ) : null}
          </div>
        </header>

        <div className={`pactor-chat-view${isEmpty ? ' pactor-chat-view--empty' : ''}`}>
          <div className="pactor-chat-messages-shell">
            <div key={activeSession.id} className="pactor-chat-messages plan-chat-scroll-area" ref={containerRef}>
              {isEmpty ? (
                <div className="plan-chat-empty-stack">
                  <div className="plan-chat-welcome">
                    <h3 className="plan-chat-welcome-title">{props.greeting}</h3>
                    {props.subtitle ? <p className="plan-chat-welcome-subtitle">{props.subtitle}</p> : null}
                    {suggestionItems.length > 0 ? (
                      <div className="plan-chat-suggestions">
                        {suggestionItems.map((item, idx) => (
                          <Button
                            key={`suggestion-${idx}-${item.label}`}
                            text={item.label}
                            icon="arrow-up-right"
                            variant="default"
                            size="small"
                            className="plan-chat-suggestion-btn"
                            disabled={isStreaming}
                            onClick={() => handleSend(item.prompt)}
                          />
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : (
                messages.map((message) => (
                  <MessageBubble
                    key={message.id}
                    message={message}
                    agent={agent}
                    runtime={runtime}
                    scope={scope}
                    showRegenerate={message.id === regenerableMessageId}
                    onRegenerate={handleRegenerate}
                    onRetry={handleRegenerate}
                    messageActions={['copy', 'regenerate']}
                  />
                ))
              )}
            </div>
            {!isFollowing && (
              <button
                type="button"
                className="pactor-chat-scroll-bottom plan-chat-scroll-bottom"
                data-slot="chat-scroll-bottom"
                onClick={scrollToBottom}
              >
                <Icon name="arrow-down" size={13} />
                <span>{newMessageCount > 0 ? `回到底部（${newMessageCount} 条新消息）` : '回到底部'}</span>
              </button>
            )}
          </div>

          <div className="pactor-chat-view__composer-dock plan-chat-composer-dock">
            <Composer
              onSend={handleSend}
              streaming={isStreaming}
              onStop={handleStop}
              models={PLAN_CHAT_MODELS}
              model={chatModel}
              onModelChange={setChatModel}
              contextSources={props.contexts}
              contextChips={contextChips}
              onContextChipsChange={setContextChips}
            />
          </div>
        </div>
      </div>
    </PlanCardConfirmContext.Provider>
  );
}
