import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  transpilePackages: [
    '@celerova/task-core',
    '@celerova/task-app',
    '@pactor-app/blocks',
    '@pactor-app/core',
    '@pactor-app/runtime',
    '@pactor-app/ui',
    '@pactor-pro/blocks',
    '@pactor-pro/components',
    '@pactor-pro/i18n',
    '@pactor-pro/license',
  ],
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
