import type { NextConfig } from 'next';

/**
 * The console talks to the core same-origin: its pages call `/v1/...` and this
 * server proxies them to the core. No CORS, no cross-port browser requests —
 * one origin serves everything.
 */
const CORE_PROXY_TARGET = process.env.CORE_PROXY_TARGET ?? 'http://localhost:4000';

const nextConfig: NextConfig = {
  // Self-hostable build: .next/standalone carries a minimal server and node_modules.
  output: 'standalone',
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: false },
  async rewrites() {
    return [
      { source: '/v1/:path*', destination: `${CORE_PROXY_TARGET}/v1/:path*` },
      // The core's probes, so the whole stack is observable from one origin.
      { source: '/healthz', destination: `${CORE_PROXY_TARGET}/healthz` },
      { source: '/readyz', destination: `${CORE_PROXY_TARGET}/readyz` },
    ];
  },
};

export default nextConfig;
