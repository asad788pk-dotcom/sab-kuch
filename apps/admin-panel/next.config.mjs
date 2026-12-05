/** @type {import('next').NextConfig} */
const demoExport = process.env.NEXT_PUBLIC_DEMO === 'true' && process.env.STATIC_EXPORT === '1';
export default {
  reactStrictMode: true,
  // `STATIC_EXPORT=1 NEXT_PUBLIC_DEMO=true next build` makes a plain static demo (no server, fake data).
  ...(demoExport ? { output: 'export', assetPrefix: '.', images: { unoptimized: true } } : {}),
};
