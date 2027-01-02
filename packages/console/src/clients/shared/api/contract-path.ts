import { ALL_CONTRACTS, type ContractDefinition } from '@celerova/contracts'

const CONTRACT_MAP = new Map<string, ContractDefinition>(
  ALL_CONTRACTS.map((contract) => [contract.operationId, contract]),
)

export function getContract(operationId: string): ContractDefinition {
  const contract = CONTRACT_MAP.get(operationId)
  if (!contract) throw new Error(`未知契约操作：${operationId}`)
  return contract
}

export function contractPath(
  operationId: string,
  params: Record<string, string | number> = {},
): string {
  return getContract(operationId).path.replace(/:([A-Za-z0-9_]+)/g, (_, key: string) => {
    const value = params[key]
    if (value === undefined) throw new Error(`缺少路径参数 ${key}：${operationId}`)
    return encodeURIComponent(String(value))
  })
}

export function apiPath(
  operationId: string,
  params?: Record<string, string | number>,
): string {
  return contractPath(operationId, params)
}

export function withQuery(
  url: string,
  query: Record<string, string | number | boolean | undefined | null>,
): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value))
    }
  }
  const encoded = search.toString()
  if (!encoded) return url
  return `${url}${url.includes('?') ? '&' : '?'}${encoded}`
}
