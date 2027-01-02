import type { TSchema } from '@sinclair/typebox'

export type ContractMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
export type ContractScope = 'tenant' | 'workspace' | 'project'

export type ContractAccess =
  | { readonly type: 'public' }
  | { readonly type: 'authenticated' }
  | { readonly type: 'resource'; readonly resource: string; readonly scope: ContractScope }

export type ContractDataScope =
  | {
      readonly require: 'tenant' | 'workspace' | 'project'
      readonly workspaceMembership?: boolean
      readonly projectMembership?: boolean
    }
  | { readonly require: 'none'; readonly reason: string }

export interface ContractDefinition<
  Params extends TSchema = TSchema,
  Query extends TSchema = TSchema,
  Body extends TSchema = TSchema,
  Response extends TSchema = TSchema,
> {
  readonly operationId: string
  readonly feature: string
  readonly method: ContractMethod
  readonly path: string
  readonly summary: string
  readonly access: ContractAccess
  readonly dataScope: ContractDataScope
  readonly request: {
    readonly params?: Params
    readonly query?: Query
    readonly body?: Body
  }
  readonly response: Response
  readonly errors: readonly string[]
  readonly successStatus?: number
  readonly exposeSecretFields?: readonly string[]
}

export function defineContract<
  Params extends TSchema,
  Query extends TSchema,
  Body extends TSchema,
  Response extends TSchema,
>(contract: ContractDefinition<Params, Query, Body, Response>): ContractDefinition<Params, Query, Body, Response> {
  return contract
}

export function resourceAccess(resource: string, scope: ContractScope = 'project'): ContractAccess {
  return { type: 'resource', resource, scope }
}

export function scoped(require: 'tenant' | 'workspace' | 'project'): ContractDataScope {
  return { require }
}

export function workspaceAccess(resource: string): ContractAccess {
  return resourceAccess(resource, 'workspace')
}

export const WORKSPACE_SCOPE: ContractDataScope = Object.freeze({ require: 'workspace' as const })
