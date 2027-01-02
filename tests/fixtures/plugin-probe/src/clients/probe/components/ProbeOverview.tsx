import { useRendererOptional } from '@pactor-app/runtime'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import {
  CreateProbeItemContract,
  ListProbeItemsContract,
  type CreateProbeItemResponse,
  type ProbeItem,
  type ProbeItemListResponse,
} from '../../../contracts/probe/index.js'

function useProbeHttp() {
  const renderer = useRendererOptional()
  if (!renderer) throw new Error('ProbeOverview must render inside Pactor')
  return renderer.context.http
}

export function ProbeOverview() {
  const http = useProbeHttp()
  const [items, setItems] = useState<ProbeItem[]>([])
  const [name, setName] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const result = (await http.request({
        method: ListProbeItemsContract.method,
        url: ListProbeItemsContract.path,
      })) as ProbeItemListResponse
      setItems(result.items)
      setError('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }, [http])

  useEffect(() => {
    void load()
  }, [load])

  const create = async (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim() || saving) return
    setSaving(true)
    try {
      await http.request({
        method: CreateProbeItemContract.method,
        url: CreateProbeItemContract.path,
        body: { name: name.trim() },
      }) as CreateProbeItemResponse
      setName('')
      await load()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSaving(false)
    }
  }

  return (
    <main className="probe-page" data-testid="probe-overview">
      <div className="probe-card">
        <h1 className="probe-heading">探针扩展</h1>
        <p className="probe-description">
          独立插件工程通过自己的契约、Cordis 组件、内存 Store 和 Pactor React 页面接入宿主。
        </p>
        <form className="probe-form" onSubmit={(event) => void create(event)}>
          <input
            aria-label="探针名称"
            className="probe-input"
            value={name}
            placeholder="输入新的探针名称"
            onChange={(event) => setName(event.target.value)}
          />
          <button className="probe-button" type="submit" disabled={saving || !name.trim()}>
            {saving ? '保存中…' : '创建探针'}
          </button>
        </form>
        {error ? <p role="alert">{error}</p> : null}
        {loading ? (
          <p>加载中…</p>
        ) : (
          <ul className="probe-list" data-testid="probe-item-list">
            {items.map((item) => (
              <li className="probe-item" data-probe-item-id={item.id} key={item.id}>
                <strong>{item.name}</strong>
                <span> · {item.id}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </main>
  )
}
