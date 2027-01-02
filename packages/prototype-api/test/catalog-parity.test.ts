// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { ALL_CONTRACTS } from '@celerova/contracts'
import { createPrototypeHarness } from './harness.js'

describe('prototype-api catalog parity', () => {
  it('registers every contract exactly once with identical transport metadata', () => {
    const harness = createPrototypeHarness()
    expect(harness.routes).toHaveLength(ALL_CONTRACTS.length)
    const seenIds = new Set(harness.routes.map((route) => route.id))
    expect(seenIds.size).toBe(harness.routes.length)
    for (const contract of ALL_CONTRACTS) {
      const route = harness.routes.find((candidate) => candidate.id === contract.operationId)
      expect(route, contract.operationId).toBeDefined()
      expect(route?.method).toBe(contract.method)
      expect(route?.path).toBe(contract.path)
      expect(route?.access).toEqual(contract.access)
      expect(route?.dataScope).toEqual(contract.dataScope)
      if (contract.request.params) expect(route?.schema?.params).toEqual(contract.request.params)
      if (contract.request.query) expect(route?.schema?.querystring).toEqual(contract.request.query)
      if (contract.request.body) expect(route?.schema?.body).toEqual(contract.request.body)
      expect(route?.schema?.response).toEqual(contract.response)
    }
  })

  it('has no extra or duplicate method/path pairs', () => {
    const harness = createPrototypeHarness()
    const pairs = harness.routes.map((route) => `${route.method} ${route.path}`)
    expect(new Set(pairs).size).toBe(pairs.length)
  })
})
