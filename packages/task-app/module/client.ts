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
  },
  actions: {},
};
