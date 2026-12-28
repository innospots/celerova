import { Suspense } from 'react';

import { TaskPocClient } from '@/components/task-views/TaskPocClient';

export default function PocPage() {
  return (
    <Suspense fallback={<main style={{ padding: 20 }}>Loading task PoC…</main>}>
      <TaskPocClient />
    </Suspense>
  );
}
