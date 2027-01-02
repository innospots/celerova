// @vitest-environment node

import { Value } from '@sinclair/typebox/value'
import { describe, expect, it } from 'vitest'
import { ALL_CONTRACTS, ApiErrorCodeSchema, PageMetaSchema } from '../../packages/contracts/src/index.js'
import { EXPECTED_OPERATIONS } from './expected-operations.js'

describe('contract catalog', () => {
  it('has unique operation ids and routes', () => {
    const ids = ALL_CONTRACTS.map((contract) => contract.operationId)
    const routes = ALL_CONTRACTS.map((contract) => `${contract.method} ${contract.path}`)
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(routes).size).toBe(routes.length)
    expect(ids).toHaveLength(EXPECTED_OPERATIONS.length)
  })

  it('contains every expected operation with matching method and path', () => {
    const actual = ALL_CONTRACTS.map(({ operationId, method, path, feature }) => ({
      operationId,
      method,
      path,
      feature,
    }))
    expect(actual).toEqual(
      EXPECTED_OPERATIONS.map(({ operationId, method, path, feature }) => ({
        operationId,
        method,
        path,
        feature,
      })),
    )
  })

  it('declares resources and stable error data', () => {
    for (const contract of ALL_CONTRACTS) {
      if (contract.access.type === 'resource') {
        expect(contract.access.resource).toMatch(
          /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)*:[a-z][a-z0-9-]*$/,
        )
      }
      expect(contract.dataScope).toMatchObject({ require: 'workspace' })
      expect(contract.errors.length).toBeGreaterThan(0)
    }
    expect(Value.Check(ApiErrorCodeSchema, 'VALIDATION_FAILED')).toBe(true)
    expect(Value.Check(PageMetaSchema, { total: 2, limit: 20, cursor: null })).toBe(true)
  })

  it('matches resources and keeps each resource focused on one feature', () => {
    const actual = ALL_CONTRACTS.map((contract) => ({
      operationId: contract.operationId,
      resource: contract.access.type === 'resource' ? contract.access.resource : undefined,
    }))
    expect(actual).toEqual(
      EXPECTED_OPERATIONS.map((operation) => ({
        operationId: operation.operationId,
        resource: operation.resource ? `celerova.${operation.resource}` : undefined,
      })),
    )
  })
})
