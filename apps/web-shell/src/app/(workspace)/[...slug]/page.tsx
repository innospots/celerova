import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";

import { resolvePublicPath } from "@pactor-app/shell/server";

import { findUserBySession, SESSION_COOKIE } from "../../../backend/session";

type PageProps = {
  params: Promise<{ slug: string[] }>;
};

/**
 * 必选 catch-all：不匹配根路径 `/`（由 next.config.ts 重定向到任务工作台），
 * 其余路径交给装配路由索引校验后由 layout 中的 PactorShellHost 渲染。
 * 未登录访问业务页面时服务端直接重定向到 /login；已登录访问 /login 回到工作台。
 */
export default async function WorkspaceCatchAllPage({ params }: PageProps) {
  const { slug } = await params;
  const publicPath = "/" + slug.join("/");
  const resolved = resolvePublicPath(publicPath);
  if (!resolved) {
    notFound();
  }

  const cookieStore = await cookies();
  const user = findUserBySession(cookieStore.get(SESSION_COOKIE)?.value);

  if (publicPath === "/login") {
    if (user) redirect("/workspace");
    return null;
  }
  if (!user) {
    redirect("/login");
  }
  return null;
}
