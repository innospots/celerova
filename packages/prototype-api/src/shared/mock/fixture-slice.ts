export function cloneFixtureSlice(rows: readonly unknown[]): Array<Record<string, any>> {
  return structuredClone(rows) as unknown as Array<Record<string, any>>
}
