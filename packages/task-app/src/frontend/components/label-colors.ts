import type { KanbanLabel } from '@pactor-pro/components';

export const LABEL_DOT_COLORS: Record<string, string> = {
  gray: 'var(--muted-foreground)',
  sky: 'var(--info)',
  rose: 'var(--tone-rose)',
  green: 'var(--success)',
  amber: 'var(--tone-amber)',
  violet: 'var(--tone-violet)',
};

const CARRIER_TONES: Record<string, string> = {
  gray: 'teal',
};

export function labelColorTokenToKanbanTone(colorToken?: string): NonNullable<KanbanLabel['tone']> {
  if (colorToken && colorToken in LABEL_DOT_COLORS) {
    return (CARRIER_TONES[colorToken] ?? colorToken) as NonNullable<KanbanLabel['tone']>;
  }
  return 'teal' as NonNullable<KanbanLabel['tone']>;
}
