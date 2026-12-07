import type { NextConfig } from "next";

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
};

export default config;
