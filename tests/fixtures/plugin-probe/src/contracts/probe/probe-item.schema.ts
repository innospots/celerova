export interface ProbeItem {
  id: string
  name: string
  createdAt: string
}

export interface ProbeItemListResponse {
  items: ProbeItem[]
  total: number
}

export interface CreateProbeItemBody {
  name: string
}

export interface CreateProbeItemResponse {
  item: ProbeItem
}

export const ProbeItemJsonSchema = {
  type: 'object',
  required: ['id', 'name', 'createdAt'],
  additionalProperties: false,
  properties: {
    id: { type: 'string', minLength: 1 },
    name: { type: 'string', minLength: 1 },
    createdAt: { type: 'string', minLength: 1 },
  },
} as const

export const ProbeItemListResponseJsonSchema = {
  type: 'object',
  required: ['items', 'total'],
  additionalProperties: false,
  properties: {
    items: {
      type: 'array',
      items: ProbeItemJsonSchema,
    },
    total: { type: 'integer', minimum: 0 },
  },
} as const

export const CreateProbeItemBodyJsonSchema = {
  type: 'object',
  required: ['name'],
  additionalProperties: false,
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 80 },
  },
} as const

export const CreateProbeItemResponseJsonSchema = {
  type: 'object',
  required: ['item'],
  additionalProperties: false,
  properties: {
    item: ProbeItemJsonSchema,
  },
} as const
