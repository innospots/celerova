import type { ProbeItem } from '../../../contracts/probe/index.js'
import { PROBE_ITEM_FIXTURE } from './probe-item.fixture.js'

export class ProbeItemStore {
  private sequence = PROBE_ITEM_FIXTURE.length
  private readonly items: ProbeItem[] = PROBE_ITEM_FIXTURE.map((item) => ({ ...item }))

  list(): ProbeItem[] {
    return this.items.map((item) => ({ ...item }))
  }

  create(name: string): ProbeItem {
    this.sequence += 1
    const item: ProbeItem = {
      id: `probe-${this.sequence}`,
      name: name.trim(),
      createdAt: '2027-01-01T00:00:00.000Z',
    }
    this.items.push(item)
    return { ...item }
  }
}
