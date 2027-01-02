import './shared/styles/console.css'

import type { ConsoleFetcher } from './shared/models/task-data-source'
import { useConsoleFetcher } from './shared/api/runtime-context'
import { useConsoleNavigate, useRouteQuery } from './shared/hooks/use-route-query'
import { ConsoleExtensionSlot } from './shared/components/ConsoleExtensionSlot'

import { AppearancePage as AppearancePageView } from './appearance/components/AppearancePage'
import { MembersView } from './member/components/MembersView'
import { MilestonesView } from './milestone/components/MilestonesView'
import { NotificationCenterView } from './notification/components/NotificationCenterView'
import { ProjectWorkbench } from './project/components/ProjectWorkbench'
import { TaskSettingsView } from './settings/components/TaskSettingsView'
import { TaskBoardView } from './task/components/TaskBoardView'
import { TaskDetailPage as TaskDetailContentView } from './task/components/TaskDetailPage'
import { WorkspaceWorkbench } from './workspace/components/WorkspaceWorkbench'

function usePageFetcher(): ConsoleFetcher {
  return useConsoleFetcher()
}

export function WorkspacePage() {
  const fetcher = usePageFetcher()
  const navigate = useConsoleNavigate()
  return (
    <>
      <WorkspaceWorkbench fetcher={fetcher} onNavigate={navigate} />
      <ConsoleExtensionSlot slot="workspace.assistant" />
    </>
  )
}

export function ProjectsPage() {
  const fetcher = usePageFetcher()
  const navigate = useConsoleNavigate()
  const query = useRouteQuery()
  const projectId = query.get('projectId') ?? undefined
  return (
    <>
      <ProjectWorkbench
        fetcher={fetcher}
        {...(projectId ? { initialProjectId: projectId } : {})}
        initialDetailOpen={query.get('detail') === '1'}
        onNavigate={navigate}
      />
      <ConsoleExtensionSlot slot="project.detail" context={{ projectId: projectId ?? null }} />
    </>
  )
}

export function TaskBoardPage() {
  const fetcher = usePageFetcher()
  const query = useRouteQuery()
  return <TaskBoardView fetcher={fetcher} initialTaskId={query.get('taskId')} />
}

export function TaskDetailPage() {
  const fetcher = usePageFetcher()
  const navigate = useConsoleNavigate()
  const query = useRouteQuery()
  return (
    <TaskDetailContentView
      fetcher={fetcher}
      onNavigate={navigate}
      {...(query.get('taskId') ? { taskId: query.get('taskId')! } : {})}
    />
  )
}

export function MilestonesPage() {
  return <MilestonesView fetcher={usePageFetcher()} />
}

export function MessagesPage() {
  const navigate = useConsoleNavigate()
  return (
    <NotificationCenterView
      fetcher={usePageFetcher()}
      onOpenTask={(taskId) =>
        navigate(`/tasks/board?taskId=${encodeURIComponent(taskId)}`)
      }
    />
  )
}

export function MembersPage() {
  const navigate = useConsoleNavigate()
  return <MembersView fetcher={usePageFetcher()} onNavigate={navigate} />
}

export function TaskSettingsPage() {
  return <TaskSettingsView fetcher={usePageFetcher()} />
}

export function AppearancePage() {
  return <AppearancePageView fetcher={usePageFetcher()} />
}

export const extensions = {
  components: {
    WorkspacePage,
    ProjectsPage,
    TaskBoardPage,
    TaskDetailPage,
    MilestonesPage,
    MessagesPage,
    MembersPage,
    TaskSettingsPage,
    AppearancePage,
  },
  actions: {},
  messages: {
    'zh-CN': {
      'celerova.console.workspace.title': '工作台',
      'celerova.console.projects.title': '项目',
      'celerova.console.taskBoard.title': '任务视图',
      'celerova.console.taskDetail.title': '任务详情',
    },
    'en-US': {
      'celerova.console.workspace.title': 'Workspace',
      'celerova.console.projects.title': 'Projects',
      'celerova.console.taskBoard.title': 'Tasks',
      'celerova.console.taskDetail.title': 'Task details',
    },
  },
}

export * from './appearance/components/AppearancePage'
export * from './member/components/MembersView'
export * from './milestone/components/MilestonesView'
export * from './notification/components/NotificationCenterView'
export * from './project/components/ProjectDetailDialog'
export * from './project/components/ProjectWorkbench'
export { TaskBoardView } from './task/components/TaskBoardView'
export {
  TaskDetailPage as TaskDetailContent,
  type TaskDetailPageProps,
} from './task/components/TaskDetailPage'
export * from './task/components/TaskDetailShell'
export * from './task/components/TaskCollaborationPanel'
export * from './task/components/TaskRelationsPanel'
export * from './task/components/TaskReviewPanel'
export * from './task/components/TaskRunsPanel'
export * from './task/components/AgentWorkloadPanel'
export * from './task/components/SavedQueryNavPanel'
export * from './settings/components/TaskSettingsView'
export * from './settings/components/TaskFieldsSettings'
export * from './settings/components/StatusSchemeDesigner'
export * from './settings/components/FieldAccessMatrix'
export * from './settings/components/LabelDictionaryCard'
export * from './settings/components/FieldDraftEditor'
export * from './shared/components/AsyncState'
export * from './shared/components/ConsoleExtensionSlot'
export * from './shared/components/PlanChatPanel'
export * from './shared/components/PlanInlinePreviewCard'
export * from './shared/components/ProOrFallbackView'
export * from './shared/components/ProSummaryOrFallbackPanel'
export * from './shared/api/console-api'
export * from './shared/api/console-fetcher'
export * from './shared/api/contract-path'
export * from './shared/api/runtime-context'
export * from './shared/hooks/use-console-appearance'
export * from './shared/hooks/use-route-query'
export * from './shared/hooks/use-unread-notification-count'
export * from './workspace/components/WorkspaceWorkbench'
