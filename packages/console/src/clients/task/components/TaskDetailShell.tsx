import { MetaFieldInput } from '@pactor-app/blocks';
import {
  Badge,
  Button,
} from '@pactor-app/ui/components';
import type { ReactNode } from 'react';

import { contributionsForSlot } from '../../shared/models/task-view-types'
import type { FieldDefinitionView, SlotContributionInput } from '../../shared/models/task-view-types'
import { coerceFieldValue } from '../../shared/models/field-adapter'
import { ConsoleExtensionSlot } from '../../shared/components/ConsoleExtensionSlot'

const FIXED_RENDERED_SLOTS = [
  'task-detail.actions',
  'task-detail.sidebar',
  'detail.actions',
  'detail.sidebar.afterProperties',
] as const;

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
}

export function TaskDetailShell(props: TaskDetailShellProps): ReactNode {
  const slotsToRender = FIXED_RENDERED_SLOTS.map((slot) => ({
    slot,
    items: contributionsForSlot(slot, props.slotContributions?.[slot] ?? []),
  })).filter((entry) => entry.items !== null);

  return (
    <section className="task-detail-shell ledger-panel" data-task-detail-shell="true" aria-label={props.title} style={{ padding: 14 }}>
      <header style={{ display: 'grid', gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 16, lineHeight: 1.4, fontWeight: 600 }}>{props.title}</h2>
        <div className="task-detail-shell__status-grid">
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
        <div className="task-detail-shell__status-actions">
          {props.statusActions.map((action) => (
            <Button
              key={action.id}
              text={action.label}
              size="small"
              variant="primary"
              disabled={Boolean(props.readOnly || action.disabled)}
              onClick={() => void props.onStatusAction?.(action.id, action.targetStatusId)}
            />
          ))}
        </div>
      )}

      {props.properties && props.properties.length > 0 && (
        <div className="task-detail-shell__properties" style={{ display: 'grid', gap: 10 }}>
          {props.properties.map(({ field, value }) => (
            <div key={field.fieldId} style={{ display: 'grid', gap: 4, fontSize: 12 }}>
              <span>{field.label}{field.required ? ' *' : ''}</span>
              <MetaFieldInput
                valueType={field.valueType}
                {...(field.cardinality !== undefined ? { cardinality: field.cardinality } : {})}
                {...(field.options !== undefined ? { options: field.options } : {})}
                {...(field.unit !== undefined ? { unit: field.unit } : {})}
                {...(field.precision !== undefined ? { precision: field.precision } : {})}
                {...(field.emptyLabel !== undefined ? { emptyLabel: field.emptyLabel } : {})}
                value={coerceFieldValue(value) ?? null}
                {...(props.readOnly !== undefined ? { readOnly: props.readOnly } : {})}
                onChange={(next) => props.onFieldChange?.(field.fieldId, next)}
              />
            </div>
          ))}
        </div>
      )}

      {slotsToRender.map(({ slot, items }) => (
        <ConsoleExtensionSlot
          key={slot}
          slot={slot}
          contributions={items ?? []}
          context={{ title: props.title, readOnly: Boolean(props.readOnly) }}
        />
      ))}
    </section>
  );
}
