"use client";

import { Suspense, useEffect } from "react";
import { AppShell, PactorShellHost } from "@pactor-app/shell/client";
import { Spinner, Text } from "@pactor-app/ui/components";

import { moduleExtensions } from "@generated/pactor/client-registry";
import { CelerovaLogin } from "./CelerovaLogin";
import { CelerovaNavigation } from "./CelerovaNavigation";

const HOST_COMPONENTS = {
  ShellNavigation: CelerovaNavigation,
  Login: CelerovaLogin,
};

/**
 * 工作区外壳：sitemap 模式（菜单/布局由 Pactor DSL 布局链承担）。
 * 不使用整页/全屏 loading；仅数据区块内部展示局部 loading。
 * 同时接管客户端会话失效：任何业务 API 返回 401 时跳回登录页。
 */
export function WorkspaceShell({ locale }: { locale: string }) {
  useEffect(() => {
    const originalFetch = window.fetch.bind(window);
    const guardedFetch: typeof fetch = async (input, init) => {
      const res = await originalFetch(input, init);
      const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const pathOnly = rawUrl.startsWith("http") ? new URL(rawUrl, window.location.origin).pathname : rawUrl.split("?")[0];
      const isBusinessApi = pathOnly.startsWith("/api/") && !pathOnly.startsWith("/api/auth/");
      if (isBusinessApi && res.status === 401 && window.location.pathname !== "/login") {
        window.location.replace("/login");
        return new Promise<Response>(() => {});
      }
      return res;
    };
    window.fetch = guardedFetch;
    return () => {
      if (window.fetch === guardedFetch) window.fetch = originalFetch;
    };
  }, []);

  return (
    <AppShell
      menu={{ mode: "sitemap" }}
      layout={{ variant: "side-fixed" }}
      renderSubApp={() => (
        <Suspense fallback={null}>
          <PactorShellHost
            extensions={moduleExtensions}
            components={HOST_COMPONENTS}
            locale={locale}
            fallbacks={{
              loading: (
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8, padding: 12 }}>
                  <Spinner size="sm" />
                  <Text size="small" type="secondary">加载中…</Text>
                </span>
              ),
            }}
          />
        </Suspense>
      )}
    />
  );
}
