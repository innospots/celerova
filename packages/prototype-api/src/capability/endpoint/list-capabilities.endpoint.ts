import type { ApiRegistry } from '@comlino/service'
import { ListCapabilitiesContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'

const BOT_SCOPES = [
  'task:read',
  'task:write',
  'run:claim',
  'run:heartbeat',
  'run:report',
  'run:control',
]

export function bindListCapabilitiesEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  bindContract(api, ListCapabilitiesContract, store, ({ actorId }) => {
    const membership = store.db.membership.find((entry) => entry.principal_id === actorId)
    return {
      apiVersion: 'v1',
      platform: 'celerova',
      features: {
        proUi: true,
        agentRuns: true,
        tasks: true,
        customFields: true,
        labels: true,
        savedQueries: true,
        navigation: true,
        comments: true,
        notifications: true,
        milestones: true,
        reviews: true,
        relations: true,
        botTokens: true,
        claimNext: true,
      },
      agentRun: {
        statuses: ['queued', 'running', 'waiting_input', 'waiting_approval', 'paused', 'succeeded', 'failed', 'canceled', 'lost'],
        activeStatuses: ['queued', 'running', 'waiting_input', 'waiting_approval', 'paused'],
        controlActions: ['pause', 'resume', 'cancel', 'retry', 'takeover'],
        claimModes: ['manual', 'auto_assign'],
        botScopes: BOT_SCOPES,
        lease: { defaultTtlSeconds: 60, minTtlSeconds: 5, maxTtlSeconds: 600, expiredStatus: 'lost' },
        adapters: [{ id: 'external-pull', capabilities: { pull: true, control: ['pause', 'resume', 'cancel'] } }],
      },
      caller: {
        kind: 'user',
        principalId: actorId,
        workspaceRole: membership?.role ?? 'member',
        scopes: [],
        allowedActions: ['task:read', 'task:write', 'run:control'],
      },
    }
  })
}
