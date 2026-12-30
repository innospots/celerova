'use client';

import { Popconfirm } from '@pactor-app/ui/components';
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';

interface PendingDeleteRow {
  rowId: string;
  title: string;
  left: number;
  top: number;
  width: number;
  height: number;
  seq: number;
}

export function DataTableDeleteGuard(props: {
  children: ReactNode;
  onDelete: (rowId: string) => Promise<void>;
  resolveTitle?: (rowId: string) => string;
  description?: string;
}) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const seqRef = useRef(0);
  const [pending, setPending] = useState<PendingDeleteRow | null>(null);

  const handleClickCapture = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const btn = target?.closest?.('button') as HTMLButtonElement | null;
    if (!btn || !btn.getAttribute('aria-label')?.startsWith('删除 ')) return;
    if (overlayRef.current?.contains(btn)) return;
    const tr = btn.closest('tr[data-row]');
    if (!tr) return;

    e.preventDefault();
    e.stopPropagation();

    const rowId = tr.getAttribute('data-row') ?? '';
    if (!rowId) return;
    seqRef.current += 1;
    const r = btn.getBoundingClientRect();
    setPending({
      rowId,
      title: props.resolveTitle?.(rowId) || (btn.getAttribute('aria-label') ?? '').slice(3).trim(),
      left: r.left,
      top: r.top,
      width: Math.max(r.width, 24),
      height: Math.max(r.height, 24),
      seq: seqRef.current,
    });
  };

  useEffect(() => {
    if (!pending) return;
    const trigger = overlayRef.current?.querySelector<HTMLElement>('[data-slot="popconfirm-trigger-wrap"]');
    trigger?.click();
  }, [pending]);

  return (
    <div onClickCapture={handleClickCapture}>
      {props.children}
      {pending ? (
        <div
          ref={overlayRef}
          style={{
            position: 'fixed',
            left: pending.left,
            top: pending.top,
            width: pending.width,
            height: pending.height,
            zIndex: 60,
            pointerEvents: 'none',
          }}
        >
          <Popconfirm
            key={`${pending.rowId}-${pending.seq}`}
            title={`确认删除「${pending.title}」？`}
            description={props.description ?? '删除后不可撤销，请确认后再操作。'}
            confirmText="删除"
            cancelText="取消"
            danger
            onCancel={() => setPending(null)}
            onConfirm={() => {
              const id = pending.rowId;
              setPending(null);
              void props.onDelete(id);
            }}
          >
            <span style={{ display: 'block', width: '100%', height: '100%' }} />
          </Popconfirm>
        </div>
      ) : null}
    </div>
  );
}
