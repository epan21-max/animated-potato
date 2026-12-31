import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // NOTE: `cacheComponents` / `partialPrefetching` from the starter are intentionally
  // disabled. Every page here is a client shell that talks to the API routes, and the
  // route handlers read SQLite at request time, so there is nothing to statically cache.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // pdf-parse (pdfjs-dist under the hood) and adm-zip read Node APIs at require time;
  // keep them as regular Node modules instead of bundling them into the server chunks.
  serverExternalPackages: ["pdf-parse", "adm-zip"],
  // Uploads are parsed by the route handlers themselves; disable the default body parser size limit for the proxy.
  experimental: {
    // Allow large multipart bodies (video uploads up to 50MB) to reach the routes.
    proxyClientMaxBodySize: "60mb",
  },
};

export default nextConfig;
