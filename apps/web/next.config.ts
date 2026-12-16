import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  // Static exports cannot run withPlausibleProxy's Next server rewrites.
  // Nginx proxies the script; the browser sends events to p.monstersdna.com.
};

export default nextConfig;
