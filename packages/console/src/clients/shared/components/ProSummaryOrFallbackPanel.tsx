import { ProgressBreakdownCard } from '@pactor-pro/components';

import { ProOrFallbackView } from './ProOrFallbackView'

export interface ProSummaryPanelArgs {
  forceFallback?: boolean;
  title?: string;
  completionRate?: number | null;
}

export function ProSummaryOrFallbackPanel(props: ProSummaryPanelArgs) {
  return (
    <ProOrFallbackView
      {...(props.forceFallback !== undefined ? { forceFallback: props.forceFallback } : {})}
    >
      <ProgressBreakdownCard
        title={props.title ?? 'Task progress'}
        completionRate={props.completionRate === undefined ? 0.5 : props.completionRate}
        segments={[
          { key: 'done', label: 'Done', count: 2, colorToken: 'green' },
          { key: 'active', label: 'Active', count: 1, colorToken: 'blue' },
          { key: 'todo', label: 'Todo', count: 1, colorToken: 'gray' },
        ]}
      />
    </ProOrFallbackView>
  );
}
