import '../src/frontend/components/task-app.css';

import { FieldAccessMatrix, StatusSchemeDesigner } from '@pactor-pro/blocks';
import {
  DataGrid,
  GanttChart,
  Kanban,
  ProgressBreakdownCard,
  RangeTimeline,
  WeekCalendar,
} from '@pactor-pro/components';

import { OpenSourceTaskFallback } from '../src/frontend/components/OpenSourceTaskFallback';
import { ProSummaryOrFallbackPanel } from '../src/frontend/components/ProSummaryOrFallbackPanel';
import { TaskDetailShell } from '../src/frontend/components/TaskDetailShell';
import { TaskBoardView } from '../src/frontend/components/TaskBoardView';
import { TaskFieldsSettings } from '../src/frontend/components/TaskFieldsSettings';
import { MilestonesView } from '../src/frontend/components/MilestonesView';
import { NotificationCenterView } from '../src/frontend/components/NotificationCenterView';
import { WorkspaceWorkbench } from '../src/frontend/components/WorkspaceWorkbench';
import { ProjectWorkbench } from '../src/frontend/components/ProjectWorkbench';

export const extensions = {
  components: {
    DataGrid,
    GanttChart,
    Kanban,
    ProgressBreakdownCard,
    RangeTimeline,
    WeekCalendar,
    FieldAccessMatrix,
    StatusSchemeDesigner,
    OpenSourceTaskFallback,
    ProSummaryOrFallbackPanel,
    TaskDetailShell,
    TaskBoardView,
    TaskFieldsSettings,
    MilestonesView,
    NotificationCenterView,
    WorkspaceWorkbench,
    ProjectWorkbench,
  },
  actions: {},
};
