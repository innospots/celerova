import type { KanbanLabel } from '@pactor-pro/components'

export const LABEL_DOT_COLORS: Record<string, string> = {
  gray: 'var(--muted-foreground)',
  sky: 'var(--info)',
  rose: 'var(--tone-rose)',
  green: 'var(--success)',
  amber: 'var(--tone-amber)',
  violet: 'var(--tone-violet)',
};

export const LABEL_TOKEN_HEX: Record<string, string> = {
  gray: '#737373',
  sky: '#2b7fff',
  rose: '#f4455d',
  green: '#00bc7d',
  amber: '#ee9e10',
  violet: '#8c67f2',
};

export const LABEL_TOKEN_NAMES: Record<string, string> = {
  gray: '灰色',
  sky: '蓝色',
  rose: '红色',
  green: '绿色',
  amber: '琥珀',
  violet: '紫色',
};

export const LABEL_COLOR_PRESETS: string[] = Object.values(LABEL_TOKEN_HEX);

export function labelColorTokenToHex(colorToken?: string): string {
  return (colorToken && LABEL_TOKEN_HEX[colorToken]) || LABEL_TOKEN_HEX.gray || '#737373';
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [parseInt(clean.slice(0, 2), 16), parseInt(clean.slice(2, 4), 16), parseInt(clean.slice(4, 6), 16)];
}

export function labelHexToColorToken(hex: string): string {
  const normalized = hex.trim().toLowerCase().replace(/^#([0-9a-f]{3})$/i, (_m, p: string) => '#' + p.split('').map((c) => c + c).join(''));
  for (const [token, presetHex] of Object.entries(LABEL_TOKEN_HEX)) {
    if (presetHex.toLowerCase() === normalized) return token;
  }
  const [r, g, b] = hexToRgb(normalized.startsWith('#') && normalized.length === 7 ? normalized : '#737373');
  let bestToken = 'gray';
  let bestDist = Infinity;
  for (const [token, presetHex] of Object.entries(LABEL_TOKEN_HEX)) {
    const [pr, pg, pb] = hexToRgb(presetHex);
    const dist = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (dist < bestDist) {
      bestDist = dist;
      bestToken = token;
    }
  }
  return bestToken;
}

const CARRIER_TONES: Record<string, string> = {
  gray: 'teal',
};

export function labelColorTokenToKanbanTone(colorToken?: string): NonNullable<KanbanLabel['tone']> {
  if (colorToken && colorToken in LABEL_DOT_COLORS) {
    return (CARRIER_TONES[colorToken] ?? colorToken) as NonNullable<KanbanLabel['tone']>;
  }
  return 'teal' as NonNullable<KanbanLabel['tone']>;
}
