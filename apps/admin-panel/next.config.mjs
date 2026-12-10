/** @type {import('next').NextConfig} */
const demoExport = process.env.NEXT_PUBLIC_DEMO === 'true' && process.env.STATIC_EXPORT === '1';
/** Browser safety headers: no framing (clickjacking), no type sniffing, no leaking full URLs to other sites. */
const securityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // Location for map pins, microphone for voice messages; camera and the rest stay off.
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=(self), payment=()' },
];

export default {
  reactStrictMode: true,
  poweredByHeader: false,
  // `STATIC_EXPORT=1 NEXT_PUBLIC_DEMO=true next build` makes a plain static demo (no server, fake data).
  ...(demoExport
    ? { output: 'export', assetPrefix: '.', images: { unoptimized: true } }
    : { async headers() { return [{ source: '/:path*', headers: securityHeaders }]; } }),
};
