import { MetaFieldInput, SlotOutlet, type SlotComponentRegistryLike } from '@pactor-app/blocks';
import type { ReactNode } from 'react';

import {
  contributionsForSlot,
  coerceFieldValue,
  type FieldDefinitionView,
  type SlotContributionInput,
} from '@celerova/task-core';

const FIXED_RENDERED_SLOTS = ['detail.actions', 'detail.sidebar.afterProperties'] as const;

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
    <section className="task-app-detail" data-task-detail-shell="true" aria-label={props.title}>
      <header>
        <h2 style={{ marginTop: 0 }}>{props.title}</h2>
        <div className="task-app-detail__status-grid">
          {props.statusLabel !== undefined && (
            <div data-detail-biz-status="true">Status: {props.statusLabel}</div>
          )}
          {props.runStatusLabel !== undefined && (
            <div data-detail-run-status="true">Run: {props.runStatusLabel}</div>
          )}
          {props.reviewNotice !== undefined && (
            <div data-detail-review-notice="true">{props.reviewNotice}</div>
          )}
        </div>
      </header>

      {props.statusActions && props.statusActions.length > 0 && (
        <div className="task-app-detail__status-actions">
          {props.statusActions.map((action) => (
            <button
              key={action.id}
              type="button"
              disabled={props.readOnly || action.disabled}
              onClick={() => void props.onStatusAction?.(action.id, action.targetStatusId)}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}

      {props.properties && props.properties.length > 0 && (
        <div className="task-app-detail__properties" style={{ display: 'grid', gap: 10 }}>
          {props.properties.map(({ field, value }) => (
            <div key={field.fieldId} style={{ display: 'grid', gap: 4 }}>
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
          components={props.slotComponents}
          contributions={items ?? []}
          context={{ title: props.title, readOnly: Boolean(props.readOnly) }}
        />
      ))}
    </section>
  );
}
