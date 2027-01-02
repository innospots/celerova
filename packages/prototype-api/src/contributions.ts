import type { ContributionRegistrar } from '@comlino/core/runtime'
import { RESOURCE_CODES } from '@celerova/contracts'

function labelKey(code: string): string {
  return code.replace(':', '.')
}

export function contribute(registrar: ContributionRegistrar): void {
  registrar.messages('celerova.prototype-api', './resources/i18n')
  registrar.resources(
    RESOURCE_CODES.map((code) => ({
      code,
      labelKey: labelKey(code),
      scope: 'workspace' as const,
      targets: ['portal'] as const,
    })),
  )
}
