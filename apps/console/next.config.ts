import type { NextConfig } from 'next';

/**
 * The console talks to the core same-origin: its pages call `/v1/...` and this
 * server proxies them to the core. No CORS, no cross-port browser requests —
 * one origin serves everything.
 */
const CORE_PROXY_TARGET = process.env.CORE_PROXY_TARGET ?? 'http://localhost:4000';

const nextConfig: NextConfig = {
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: false },
  async rewrites() {
    return [{ source: '/v1/:path*', destination: `${CORE_PROXY_TARGET}/v1/:path*` }];
  },
};

export default nextConfig;
