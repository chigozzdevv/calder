import type { NextConfig } from "next";

// CALDER_EXPORT=1 builds the static site for Firebase Hosting; it reads the API from NEXT_PUBLIC_CALDER_API_URL.
const exporting = process.env.CALDER_EXPORT === "1";

const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  transpilePackages: ["@calder/core"],
  serverExternalPackages: [
    "@calder/bindings",
    "@calder/sdk",
    "@coral-xyz/anchor",
    "@pythnetwork/pyth-solana-receiver",
    "@solana/spl-token",
    "@solana/web3.js",
  ],
  ...(exporting
    ? { output: "export" as const, distDir: ".next-export", trailingSlash: true, pageExtensions: ["tsx"] }
    : {
        async headers() {
          return [
            {
              source: "/api/:path*",
              headers: [
                { key: "Access-Control-Allow-Origin", value: "*" },
                { key: "Access-Control-Allow-Methods", value: "GET, POST, OPTIONS" },
                { key: "Access-Control-Allow-Headers", value: "content-type" },
              ],
            },
          ];
        },
      }),
};

export default config;
