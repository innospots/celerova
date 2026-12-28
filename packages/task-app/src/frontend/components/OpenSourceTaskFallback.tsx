import { DslRenderer, createRuntimeContext, useRendererOptional } from '@pactor-app/runtime';
import { Table } from '@pactor-app/ui/components';
import { useMemo } from 'react';

export const DEFAULT_FALLBACK_ROWS: Array<Record<string, unknown>> = [
  { id: 'demo-1', title: 'Fallback item A', statusCategory: 'todo' },
  { id: 'demo-2', title: 'Fallback item B', statusCategory: 'active' },
];

export interface OpenSourceTaskFallbackArgs {
  rows?: Array<Record<string, unknown>>;
  title?: string;
}

export function OpenSourceTaskFallback(props: OpenSourceTaskFallbackArgs) {
  const renderer = useRendererOptional();
  const standaloneContext = useMemo(
    () => (renderer ? null : createRuntimeContext()),
    [renderer],
  );
  const table = (
    <Table
      rowKey="id"
      columns={[
        { title: 'ID', dataIndex: 'id' },
        { title: 'Title', dataIndex: 'title' },
        { title: 'Status', dataIndex: 'statusCategory' },
      ]}
      dataSource={props.rows ?? DEFAULT_FALLBACK_ROWS}
    />
  );

  return (
    <div data-open-source-fallback="true" style={{ display: 'grid', gap: 8 }}>
      {props.title && <h3 style={{ margin: 0 }}>{props.title}</h3>}
      {renderer || !standaloneContext ? table : <DslRenderer context={standaloneContext}>{table}</DslRenderer>}
    </div>
  );
}
