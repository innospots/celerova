import { withKvRoute } from "../../../../../backend/kv-route";
import {
  createModuleDispatcher,
  type ModuleApiRouteContext,
} from "@pactor-app/shell/server";

import { moduleServers } from "@generated/pactor/server-registry";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 模块 API 统一分发入口。
 *
 * 模块 tgz 自带 server/index.mjs，装配器生成 server-registry 后由此处按
 * moduleId + 逻辑路径分发；不需要在 Shell 逐模块复制业务路由。
 *
 * 不导出 HEAD：Next 会把 HEAD 自动映射到 GET 并去掉响应体。
 */
const dispatch = createModuleDispatcher(moduleServers);

function GET__Inner(request: Request, context: ModuleApiRouteContext) {
  return dispatch(request, context);
}

function POST__Inner(request: Request, context: ModuleApiRouteContext) {
  return dispatch(request, context);
}

function PUT__Inner(request: Request, context: ModuleApiRouteContext) {
  return dispatch(request, context);
}

function PATCH__Inner(request: Request, context: ModuleApiRouteContext) {
  return dispatch(request, context);
}

function DELETE__Inner(request: Request, context: ModuleApiRouteContext) {
  return dispatch(request, context);
}

function OPTIONS__Inner(request: Request, context: ModuleApiRouteContext) {
  return dispatch(request, context);
}

export const GET = withKvRoute(GET__Inner);
export const POST = withKvRoute(POST__Inner);
export const PUT = withKvRoute(PUT__Inner);
export const PATCH = withKvRoute(PATCH__Inner);
export const DELETE = withKvRoute(DELETE__Inner);
export const OPTIONS = withKvRoute(OPTIONS__Inner);
