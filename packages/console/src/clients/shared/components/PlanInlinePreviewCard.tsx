'use client';

import { Badge, Button, Flex, Input, Text } from '@pactor-app/ui/components';
import { createContext, useContext, useState } from 'react';

import type { PlanChatItem } from '../models/plan-chat'

export interface PlanConfirmInput {
  title: string;
  projectId: string;
  projectName: string;
  items: PlanChatItem[];
}

export const PlanCardConfirmContext = createContext<(payload: PlanConfirmInput) => Promise<boolean>>(
  async () => false,
);

export function PlanInlinePreviewCard(props: {
  title?: string;
  projectId?: string;
  projectName?: string;
  items?: PlanChatItem[];
  testId?: string;
}) {
  const onConfirm = useContext(PlanCardConfirmContext);
  const [title] = useState(props.title || '任务计划预览');
  const [projectId] = useState(props.projectId || '');
  const [projectName] = useState(props.projectName || '');
  const [items, setItems] = useState<PlanChatItem[]>(() => (props.items ?? []).map((it) => ({ ...it })));
  const [editing, setEditing] = useState(false);
  const [applied, setApplied] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleConfirm = async () => {
    if (busy || applied) return;
    setBusy(true);
    try {
      const ok = await onConfirm({ title, projectId, projectName, items });
      if (ok) {
        setApplied(true);
        setEditing(false);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid={props.testId} className="chat-plan-card plan-inline-card">
      <Flex justify="space-between" align="center" gap={6}>
        <Text strong size="small">{title}</Text>
        {applied && <Badge text="已创建" tone="success" />}
      </Flex>
      <Text size="small" type="secondary">{`创建到项目：${projectName}`}</Text>
      <div className="chat-plan-items">
        {items.map((item, idx) => (
          <div key={`plan-inline-item-${idx}`} className="chat-plan-item">
            {editing && !applied ? (
              <Input
                size="small"
                ariaLabel={`预览标题-${idx}`}
                value={item.title}
                onChange={(v) =>
                  setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, title: v } : it)))
                }
              />
            ) : (
              <div className="chat-plan-title-wrap">
                <span className="chat-plan-index">{`${idx + 1}.`}</span>
                <Text size="small" strong>{item.title}</Text>
              </div>
            )}
            <span className="chat-plan-meta">
              {`${item.estimateDays}天 · ${item.dependsOn === null ? '无依赖' : '依赖上一步'}`}
            </span>
          </div>
        ))}
      </div>
      {!applied && (
        <Flex justify="end" gap={6} wrap style={{ marginTop: 2 }}>
          <Button
            text={editing ? '完成编辑' : '编辑'}
            icon="edit"
            size="small"
            variant="text"
            className="btn-quiet chat-plan-btn"
            onClick={() => setEditing((v) => !v)}
            disabled={busy}
          />
          <Button
            text="确认"
            icon="check"
            variant="primary"
            size="small"
            className="chat-plan-btn chat-plan-confirm"
            loading={busy}
            onClick={() => void handleConfirm()}
            disabled={busy}
          />
        </Flex>
      )}
    </div>
  );
}
