export function TaskDetailProbeSlot(props: {
  context?: Readonly<Record<string, unknown>>
}) {
  const taskId =
    typeof props.context?.taskId === 'string' && props.context.taskId.length > 0
      ? props.context.taskId
      : '未选择任务'
  return (
    <section className="probe-slot" data-testid="probe-task-detail-slot">
      <strong>Probe 扩展侧栏</strong>
      <div>当前任务：{taskId}</div>
    </section>
  )
}
