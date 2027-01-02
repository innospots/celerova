import type { Metadata } from "next";

import { SkinHeadScript } from "@pactor-app/shell/client";

import { AppToaster } from "../frontend/AppToaster";
import { DEFAULT_THEME_SKIN } from "../frontend/theme-preference";

import "./globals.css";
import "pactor-app/styles.css";
import "@pactor-app/appearance/styles.css";
import "@pactor-pro/components/tokens.css";
import "@pactor-pro/components/styles.css";
import "@pactor-pro/blocks/tokens.css";
import "@pactor-pro/blocks/styles.css";

export const metadata: Metadata = {
  title: "Celerova",
  description: "Celerova AI Agent 任务协作平台",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-CN" suppressHydrationWarning className="h-full antialiased">
      <head>
        {/* 主题以本地存储为准：默认 月魄素灰（yue-po），切换主题写入 localStorage['pactor.theme'] */}
        <SkinHeadScript defaultSkin={DEFAULT_THEME_SKIN} />
      </head>
      <body className="flex min-h-full flex-col bg-zinc-50 text-zinc-900">
        {children}
        <AppToaster />
      </body>
    </html>
  );
}
