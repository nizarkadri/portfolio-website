// Plain JavaScript, not next.config.ts: the runtime image installs production dependencies only, and since
// Next 15.5 loading a .ts config needs the typescript package at startup. Without it the container tries to
// npm-install typescript, fails, and exits (the 2026-12-05 outage).

// Images keep their file names when they change, so browsers may reuse them for a week and then check again.
// Within that week a returning visitor loads them from their own cache, with no request to the server at all.
const WEEK = 60 * 60 * 24 * 7;

// Applied to every route, pages and API handlers alike.
// HSTS deliberately has no `preload`: www and the apex each have their own single-SAN
// certificate. www now redirects to the apex (see redirects below); add `preload` once that
// redirect is live and confirmed in production.
const SECURITY_HEADERS = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  {
    // Most resources are same-origin (self-hosted fonts, single stylesheet), and blog media
    // loads from raw.githubusercontent.com (nizarkadri/blog-content). Ship report-only, browse
    // every route, then rename to Content-Security-Policy once violations are zero.
    // 'unsafe-inline' stays until a per-request nonce exists (the blog JSON-LD <Script> and
    // Next's inlined __next_f flight payload both need it).
    key: "Content-Security-Policy-Report-Only",
    value:
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; " +
      "img-src 'self' https://raw.githubusercontent.com data: blob:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; " +
      "base-uri 'self'; form-action 'self'; object-src 'none'",
  },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false, // stop naming the framework on every response
  images: {
    // resized copies made by next/image are kept as long as the originals
    minimumCacheTTL: WEEK,
    // allow blog images hosted in nizarkadri/blog-content without opening an arbitrary image proxy
    remotePatterns: [
      {
        protocol: "https",
        hostname: "raw.githubusercontent.com",
        pathname: "/nizarkadri/blog-content/**",
      },
    ],
  },
  async redirects() {
    // Permanent, not temporary: a 302 is re-fetched every time and is never cached as an
    // upgrade. If the load balancer / Cloud Run URL map owns the plaintext hop instead,
    // change it there — one place, and it survives app redeploys.
    return [
      {
        // nizarsway.com is the site's one address (sitemap, robots, metadataBase). www served a full
        // duplicate, so search engines indexed both and showed the www copy; send it home instead.
        source: "/:path*",
        has: [{ type: "host", value: "www.nizarsway.com" }],
        destination: "https://nizarsway.com/:path*",
        permanent: true,
      },
      {
        source: "/:path*",
        has: [{ type: "header", key: "x-forwarded-proto", value: "http" }],
        destination: "https://nizarsway.com/:path*",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        // HTML and API routes used to arrive with s-maxage=31536000, which kept serving a
        // pre-deploy shell — and a year-lived 200 for every junk blog slug — long after it
        // stopped being current. Short shared lifetime, and let revalidation do the work.
        source: "/:path*",
        headers: [
          ...SECURITY_HEADERS,
          { key: "Cache-Control", value: "public, s-maxage=300, stale-while-revalidate=86400" },
        ],
      },
      // "/:path*" also matches the two paths below, and on a repeated header key the later
      // entry wins, so they sit after it and keep their long lifetimes: image copies for a
      // week, and the content-hashed JS/CSS bundles for a year (their name changes whenever
      // their bytes do, so they can never go stale).
      {
        source: "/images/:path*",
        headers: [{ key: "Cache-Control", value: `public, max-age=${WEEK}, stale-while-revalidate=${60 * 60 * 24}` }],
      },
      {
        source: "/api/revalidate-blog",
        headers: [{ key: "Cache-Control", value: "no-store" }],
      },
      {
        source: "/_next/static/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
};

export default nextConfig;
