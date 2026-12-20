/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  compress: true,
  // Тек қолданылған функциялар бандлға кіреді — JS жеңілірек, бет тезірек ашылады
  experimental: { serverActions: { bodySizeLimit: '25mb' }, optimizePackageImports: ['date-fns'] },
};
export default nextConfig;
