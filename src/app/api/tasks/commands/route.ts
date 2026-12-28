import { getDefaultTaskHandlers } from '@/modules/server/default-handlers';

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const result = getDefaultTaskHandlers().handleCommand(body);
  return Response.json(result.body, { status: result.status });
}
