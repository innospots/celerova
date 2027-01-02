import { Badge, Button, Card, Select, Separator, Text } from '@pactor-app/ui/components'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { apiPath } from '../../shared/api/contract-path'
import {
  applyConsoleAppearance,
  DEFAULT_CONSOLE_APPEARANCE,
  normalizeAppearance,
  type ConsoleAppearance,
} from '../../shared/hooks/use-console-appearance'
import type { ConsoleFetcher } from '../../shared/models/task-data-source'

const THEME_OPTIONS = [
  { value: 'qing-hui', label: '青灰冷调' },
  { value: 'zhu-cao', label: '朱草绛红' },
  { value: 'jin-yun', label: '缙云暖橙' },
  { value: 'qiu-xiang', label: '秋香金黄' },
  { value: 'bi-shan', label: '碧山青绿' },
  { value: 'qing-ming', label: '青冥深蓝' },
  { value: 'ning-ye', label: '凝夜幽紫' },
  { value: 'jin-yu', label: '瑾瑜玄墨' },
]

const MODE_OPTIONS = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
  { value: 'system', label: '跟随系统' },
]

const ACCENT_OPTIONS = [
  { value: 'violet', label: '暮紫' },
  { value: 'blue', label: '深蓝' },
  { value: 'green', label: '松绿' },
  { value: 'amber', label: '暖金' },
  { value: 'rose', label: '绛红' },
  { value: 'slate', label: '青灰' },
]

const DENSITY_OPTIONS = [
  { value: 'comfortable', label: '舒展' },
  { value: 'compact', label: '紧凑' },
]

const NAVIGATION_OPTIONS = [
  { value: 'expanded', label: '展开侧栏' },
  { value: 'collapsed', label: '收起侧栏' },
]

async function parseBody(response: Response): Promise<Record<string, unknown>> {
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) throw new Error(String(data.reason ?? data.error ?? `HTTP ${response.status}`))
  return data
}

export function AppearancePage(props: { fetcher: ConsoleFetcher }) {
  const { fetcher } = props
  const [draft, setDraft] = useState<ConsoleAppearance>(DEFAULT_CONSOLE_APPEARANCE)
  const [navigationMode, setNavigationMode] = useState('expanded')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const next = normalizeAppearance(
        await parseBody(await fetcher(apiPath('celerova.appearance.get'))),
      )
      setDraft(next)
      setNavigationMode(String(next.navigation.mode ?? 'expanded'))
      applyConsoleAppearance(next)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setLoading(false)
    }
  }, [fetcher])

  useEffect(() => {
    void load()
  }, [load])

  const updateDraft = (patch: Partial<ConsoleAppearance>) => {
    setDraft((current) => {
      const next = { ...current, ...patch }
      applyConsoleAppearance(next)
      return next
    })
    setNotice(null)
  }

  const save = async () => {
    setSaving(true)
    setError(null)
    setNotice(null)
    try {
      const payload = {
        theme: draft.theme,
        mode: draft.colorMode,
        colorMode: draft.colorMode,
        density: draft.density,
        sidebarCollapsed: navigationMode === 'collapsed',
        accent: draft.accent,
        radius: draft.radius,
        navigation: {
          ...draft.navigation,
          mode: navigationMode,
          sidebarCollapsed: navigationMode === 'collapsed',
        },
      }
      const saved = normalizeAppearance(
        await parseBody(
          await fetcher(apiPath('celerova.appearance.update'), {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }),
        ),
      )
      setDraft(saved)
      setNavigationMode(navigationMode === 'collapsed' ? 'collapsed' : 'expanded')
      applyConsoleAppearance(saved)
      window.dispatchEvent(new CustomEvent('celerova:appearance-changed'))
      setNotice('外观设置已保存并应用')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSaving(false)
    }
  }

  const previewStyle = useMemo(
    () => ({
      ['--preview-accent' as string]: `var(--celerova-accent, var(--primary))`,
      ['--preview-radius' as string]: `${Math.max(4, draft.radius)}px`,
    }),
    [draft.radius],
  )

  if (loading) {
    return (
      <div className="appearance-page" data-testid="appearance-page">
        <Card title="外观与主题">
          <Text type="secondary">正在读取外观设置…</Text>
        </Card>
      </div>
    )
  }

  return (
    <div className="appearance-page" data-testid="appearance-page">
      <div className="appearance-page__header">
        <div>
          <h1>外观与主题</h1>
          <Text type="secondary">
            调整界面主题、明暗模式、导航形态和密度；保存后写入原型端点并在刷新后恢复。
          </Text>
        </div>
        <Button
          text={saving ? '正在保存…' : '保存并应用'}
          icon="save"
          variant="primary"
          loading={saving}
          onClick={() => void save()}
        />
      </div>

      {error ? <div className="appearance-page__message appearance-page__message--error">{error}</div> : null}
      {notice ? <div className="appearance-page__message appearance-page__message--success">{notice}</div> : null}

      <div className="appearance-page__layout">
        <div className="appearance-page__controls">
          <Card title="主题风格">
            <div className="appearance-theme-grid">
              {THEME_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className="appearance-theme-option"
                  data-selected={draft.theme === option.value ? 'true' : 'false'}
                  aria-pressed={draft.theme === option.value}
                  onClick={() => updateDraft({ theme: option.value })}
                >
                  <span className={`appearance-theme-swatch appearance-theme-swatch--${option.value}`} />
                  <span>{option.label}</span>
                </button>
              ))}
            </div>
          </Card>

          <Card title="显示与布局">
            <div className="appearance-field-grid">
              <label className="appearance-field">
                <Text size="small" type="secondary">颜色模式</Text>
                <Select
                  options={MODE_OPTIONS}
                  value={draft.colorMode}
                  allowClear={false}
                  onChange={(value) =>
                    updateDraft({ colorMode: String(value) as ConsoleAppearance['colorMode'] })
                  }
                />
              </label>
              <label className="appearance-field">
                <Text size="small" type="secondary">强调色</Text>
                <Select
                  options={ACCENT_OPTIONS}
                  value={draft.accent}
                  allowClear={false}
                  onChange={(value) => updateDraft({ accent: String(value) })}
                />
              </label>
              <label className="appearance-field">
                <Text size="small" type="secondary">界面密度</Text>
                <Select
                  options={DENSITY_OPTIONS}
                  value={draft.density}
                  allowClear={false}
                  onChange={(value) =>
                    updateDraft({ density: String(value) as ConsoleAppearance['density'] })
                  }
                />
              </label>
              <label className="appearance-field">
                <Text size="small" type="secondary">导航外观</Text>
                <Select
                  options={NAVIGATION_OPTIONS}
                  value={navigationMode}
                  allowClear={false}
                  onChange={(value) => {
                    const next = String(value)
                    setNavigationMode(next)
                    setNotice(null)
                  }}
                />
              </label>
              <label className="appearance-field appearance-field--wide">
                <div className="appearance-field__label-row">
                  <Text size="small" type="secondary">圆角大小</Text>
                  <Badge text={`${draft.radius}px`} tone="neutral" />
                </div>
                <input
                  aria-label="圆角大小"
                  type="range"
                  min={4}
                  max={20}
                  step={2}
                  value={draft.radius}
                  onChange={(event) => updateDraft({ radius: Number(event.target.value) })}
                />
              </label>
            </div>
          </Card>
        </div>

        <Card title="实时预览" className="appearance-preview-card">
          <div className="appearance-preview" style={previewStyle}>
            <div className="appearance-preview__rail" aria-hidden="true">
              <span className="appearance-preview__logo" />
              <span className="appearance-preview__nav appearance-preview__nav--active" />
              <span className="appearance-preview__nav" />
              <span className="appearance-preview__nav" />
              <span className="appearance-preview__nav" />
            </div>
            <div className="appearance-preview__main">
              <div className="appearance-preview__top">
                <span className="appearance-preview__title">Celerova · 任务工作台</span>
                <span className="appearance-preview__badge">演示模式</span>
              </div>
              <Separator />
              <div className="appearance-preview__cards">
                <div className="appearance-preview__card">
                  <span className="appearance-preview__label">进行中</span>
                  <strong>12</strong>
                  <span className="appearance-preview__bar" />
                </div>
                <div className="appearance-preview__card">
                  <span className="appearance-preview__label">待审核</span>
                  <strong>4</strong>
                  <span className="appearance-preview__bar appearance-preview__bar--short" />
                </div>
              </div>
              <div className="appearance-preview__line" />
              <div className="appearance-preview__line appearance-preview__line--short" />
              <div className="appearance-preview__actions">
                <span className="appearance-preview__button">主要操作</span>
                <span className="appearance-preview__button appearance-preview__button--quiet">次要操作</span>
              </div>
            </div>
          </div>
          <div className="appearance-preview__meta">
            <Text size="small" type="secondary">
              当前主题：{THEME_OPTIONS.find((item) => item.value === draft.theme)?.label ?? draft.theme}
            </Text>
            <Text size="small" type="secondary">{`上次保存：${draft.updatedAt ?? '尚未保存'}`}</Text>
          </div>
        </Card>
      </div>
    </div>
  )
}
