import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { MEMBER_RESOURCES } from '../shared/resources.js'
import { ListMembersResponseSchema } from './member.schema.js'

export const ListMembersContract = defineContract({
  operationId: 'celerova.member.list',
  feature: 'member',
  method: 'GET',
  path: '/api/v1/members',
  summary: '列出成员',
  access: workspaceAccess(MEMBER_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { query: QuerySchema },
  response: ListMembersResponseSchema,
  errors: ReadErrors,
})
