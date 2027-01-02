import type { ContributionRegistrar } from '@comlino/core/runtime'
import {
  PROBE_VIEW_RESOURCE,
  PROBE_WRITE_RESOURCE,
} from '../contracts/probe/index.js'

export function contribute(registrar: ContributionRegistrar): void {
  registrar.messages('test.celerova.probe', './resources/i18n')
  registrar.resources([
    {
      code: PROBE_VIEW_RESOURCE,
      labelKey: 'test.celerova.probe.view',
      scope: 'workspace',
      targets: ['portal'],
    },
    {
      code: PROBE_WRITE_RESOURCE,
      labelKey: 'test.celerova.probe.write',
      scope: 'workspace',
      targets: ['portal'],
    },
  ])
}
