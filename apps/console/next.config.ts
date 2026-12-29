import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // The console is typechecked by its own script; ESLint is not part of its bar yet.
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: false },
};

export default nextConfig;
