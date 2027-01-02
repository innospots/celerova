import { Button, Empty, Message } from '@pactor-app/ui/components'
import type { ReactNode } from 'react'

export interface AsyncStateProps {
  loading?: boolean
  error?: string | null
  empty?: boolean
  forbidden?: boolean
  onRetry?: () => void
  children?: ReactNode
}

export function AsyncState(props: AsyncStateProps) {
  if (props.forbidden) {
    return (
      <Empty
        title="无权访问"
        description="当前账号没有访问此内容所需的权限。"
      />
    )
  }
  if (props.loading) {
    return (
      <div role="status" aria-live="polite" className="async-state">
        正在加载…
      </div>
    )
  }
  if (props.error) {
    return (
      <div className="async-state async-state--error">
        <Message content={props.error} variant="error" />
        {props.onRetry ? (
          <Button text="重试" size="small" variant="text" onClick={props.onRetry} />
        ) : null}
      </div>
    )
  }
  if (props.empty) {
    return <Empty title="暂无数据" description="当前条件下没有可展示的内容。" />
  }
  return <>{props.children}</>
}
