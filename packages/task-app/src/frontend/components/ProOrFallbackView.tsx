import { Component, type ReactNode } from 'react';

import { OpenSourceTaskFallback } from './OpenSourceTaskFallback';

interface ProBoundaryState {
  failed: boolean;
}

class ProErrorBoundary extends Component<
  { fallbackRows?: Array<Record<string, unknown>>; children?: ReactNode },
  ProBoundaryState
> {
  state: ProBoundaryState = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return <OpenSourceTaskFallback rows={this.props.fallbackRows} />;
    }
    return this.props.children ?? null;
  }
}

export interface ProOrFallbackViewArgs {
  forceFallback?: boolean;
  fallbackRows?: Array<Record<string, unknown>>;
  resetKey?: string | number;
  children?: ReactNode;
}

export function ProOrFallbackView(props: ProOrFallbackViewArgs) {
  if (props.forceFallback) {
    return <OpenSourceTaskFallback rows={props.fallbackRows} />;
  }
  return (
    <ProErrorBoundary key={props.resetKey} fallbackRows={props.fallbackRows}>
      {props.children}
    </ProErrorBoundary>
  );
}
