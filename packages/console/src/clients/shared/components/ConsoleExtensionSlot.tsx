import { createElement, useMemo, type ComponentType, type ReactNode } from 'react'
import { useRendererOptional } from '@pactor-app/runtime'
import type { SlotContributionInput } from '../models/task-view-types'

export interface ConsoleExtensionSlotProps {
  slot: string
  contributions?: readonly SlotContributionInput[]
  context?: Readonly<Record<string, unknown>>
  className?: string
  renderEmpty?: ReactNode
}

interface ComponentEntry {
  component: ComponentType<Record<string, unknown>>
  withScope?: boolean
}

const PREFIX = 'celerova.slot.'

function normalizeEntry(entry: unknown): ComponentEntry | null {
  if (!entry) return null
  if (typeof entry === 'function') {
    return { component: entry as ComponentType<Record<string, unknown>> }
  }
  if (typeof entry === 'object' && 'component' in entry) {
    const candidate = entry as { component?: unknown; withScope?: unknown }
    if (typeof candidate.component === 'function') {
      return {
        component: candidate.component as ComponentType<Record<string, unknown>>,
        ...(candidate.withScope === true ? { withScope: true } : {}),
      }
    }
  }
  return null
}

export function listExtensionSlotEntries(
  registry: { list(): string[]; get(name: string): unknown } | undefined,
  slot: string,
): Array<{ name: string; entry: ComponentEntry }> {
  if (!registry) return []
  const prefix = `${PREFIX}${slot}.`
  return registry
    .list()
    .filter((name) => name.startsWith(prefix))
    .sort()
    .flatMap((name) => {
      const entry = normalizeEntry(registry.get(name))
      return entry ? [{ name, entry }] : []
    })
}

export function ConsoleExtensionSlot(props: ConsoleExtensionSlotProps): ReactNode {
  const renderer = useRendererOptional()
  const components = renderer?.context.components
  const entries = useMemo(() => {
    const registered = listExtensionSlotEntries(components, props.slot)
    const seen = new Set(registered.map((item) => item.name))
    const explicit = (props.contributions ?? []).flatMap((contribution) => {
      if (seen.has(contribution.componentId)) return []
      const entry = normalizeEntry(components?.get(contribution.componentId))
      if (!entry) return []
      seen.add(contribution.componentId)
      return [{ name: contribution.componentId, entry }]
    })
    return [...registered, ...explicit]
  }, [components, props.contributions, props.slot])

  if (entries.length === 0) return props.renderEmpty ?? null

  return (
    <div className={props.className} data-console-slot={props.slot}>
      {entries.map(({ name, entry }) =>
        createElement(entry.component, {
          key: name,
          slot: props.slot,
          context: props.context ?? {},
          ...(entry.withScope ? { dslChildren: undefined } : {}),
        }),
      )}
    </div>
  )
}
