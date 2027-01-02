import './probe/styles.css'

import { ProbeOverview } from './probe/components/ProbeOverview.js'
import { ProbeSettings } from './probe/components/ProbeSettings.js'
import { TaskDetailProbeSlot } from './probe/components/TaskDetailProbeSlot.js'

export const extensions = {
  components: {
    ProbeOverview,
    ProbeSettings,
    'celerova.slot.task-detail.sidebar.test.celerova.probe': TaskDetailProbeSlot,
  },
  actions: {},
  messages: {
    'zh-CN': {
      'test.celerova.probe.title': '探针扩展',
    },
    'en-US': {
      'test.celerova.probe.title': 'Probe Extension',
    },
  },
}
