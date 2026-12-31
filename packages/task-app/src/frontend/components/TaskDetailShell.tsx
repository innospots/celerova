import { MetaFieldInput, SlotOutlet, type SlotComponentRegistryLike } from '@pactor-app/blocks';
import {
  Badge,
  Button,
} from '@pactor-app/ui/components';
import type { ReactNode } from 'react';

import {
  TASK_DETAIL_SLOTS,
  contributionsForSlot,
  coerceFieldValue,
  type FieldDefinitionView,
  type SlotContributionInput,
} from '@celerova/task-core';

const FIXED_RENDERED_SLOTS = ['detail.actions', 'detail.sidebar.afterProperties'] as const;
const SLOT_WHITELIST: string[] = [...TASK_DETAIL_SLOTS];

export interface TaskDetailPropertyEntry {
  field: FieldDefinitionView;
  value: unknown;
}

export interface TaskStatusActionItem {
  id: string;
  label: string;
  targetStatusId: string;
  disabled?: boolean;
}

export interface TaskDetailShellProps {
  title: string;
  statusLabel?: string;
  runStatusLabel?: string;
  reviewNotice?: string;
  readOnly?: boolean;
  statusActions?: TaskStatusActionItem[];
  onStatusAction?: (actionId: string, targetStatusId: string) => void | Promise<void>;
  properties?: TaskDetailPropertyEntry[];
  onFieldChange?: (fieldId: string, value: unknown) => void;
  slotContributions?: Record<string, SlotContributionInput[]>;
  slotComponents?: SlotComponentRegistryLike;
}

export function TaskDetailShell(props: TaskDetailShellProps): ReactNode {
  const slotsToRender = FIXED_RENDERED_SLOTS.map((slot) => ({
    slot,
    items: contributionsForSlot(slot, props.slotContributions?.[slot] ?? []),
  })).filter((entry) => entry.items !== null);

  return (
    <section className="task-app-detail ledger-panel" data-task-detail-shell="true" aria-label={props.title} style={{ padding: 14 }}>
      <header style={{ display: 'grid', gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 16, lineHeight: 1.4, fontWeight: 600 }}>{props.title}</h2>
        <div className="task-app-detail__status-grid">
          {props.statusLabel !== undefined && (
            <div data-detail-biz-status="true">
              <Badge text={`状态：${props.statusLabel}`} tone="neutral"  />
            </div>
          )}
          {props.runStatusLabel !== undefined && (
            <div data-detail-run-status="true">
              <Badge text={`运行：${props.runStatusLabel}`} variant="outline" />
            </div>
          )}
          {props.reviewNotice !== undefined && (
            <div data-detail-review-notice="true">
              <Badge text={props.reviewNotice} tone="info"  />
            </div>
          )}
        </div>
      </header>

      {props.statusActions && props.statusActions.length > 0 && (
        <div className="task-app-detail__status-actions">
          {props.statusActions.map((action) => (
            <Button
              key={action.id}
              text={action.label}
              size="small"
              variant="primary"
              disabled={props.readOnly || action.disabled}
              onClick={() => void props.onStatusAction?.(action.id, action.targetStatusId)}
            />
          ))}
        </div>
      )}

      {props.properties && props.properties.length > 0 && (
        <div className="task-app-detail__properties" style={{ display: 'grid', gap: 10 }}>
          {props.properties.map(({ field, value }) => (
            <div key={field.fieldId} style={{ display: 'grid', gap: 4, fontSize: 12 }}>
              <span>{field.label}{field.required ? ' *' : ''}</span>
              <MetaFieldInput
                valueType={field.valueType}
                cardinality={field.cardinality}
                options={field.options}
                unit={field.unit}
                precision={field.precision}
                emptyLabel={field.emptyLabel}
                value={coerceFieldValue(value) ?? undefined}
                readOnly={props.readOnly}
                onChange={(next) => props.onFieldChange?.(field.fieldId, next)}
              />
            </div>
          ))}
        </div>
      )}

      {slotsToRender.map(({ slot, items }) => (
        <SlotOutlet
          key={slot}
          slot={slot}
          allowedSlots={SLOT_WHITELIST}
          components={props.slotComponents}
          contributions={items ?? []}
          context={{ title: props.title, readOnly: Boolean(props.readOnly) }}
        />
      ))}
    </section>
  );
}
