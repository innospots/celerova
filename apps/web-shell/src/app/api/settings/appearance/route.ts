/**
 * 主题与外观模式以浏览器 localStorage 为准（pactor.theme / pactor.mode），默认 月魄素灰（yue-po）。
 * 返回 204 空响应使 ShellAppearanceProvider 的 response.json() 落入空 catch，
 * 不再用服务端文件里的 theme=null 覆盖或清空 localStorage 中的用户主题选择。
 */
export const GET = () =>
  new Response(null, {
    status: 204,
    headers: { "cache-control": "no-store" },
  });
