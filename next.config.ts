import type { NextConfig } from 'next';

const isDevelopment = process.env.NODE_ENV === 'development';

// Modul yang sudah punya Route Handler Next tidak lagi diproxy ke Fastify di dev.
// Pengecualian per PREFIX modul; bukan forwarder/registry baru.
export const DEV_API_REWRITE_SOURCE = '/api/:path((?!(?:health|auth|handbook|projects)(?:/|$)).*)';

const nextConfig: NextConfig = {
  typescript: {
    tsconfigPath: './tsconfig.next.json',
  },
  ...(isDevelopment
    ? {
        async rewrites() {
          return {
            // beforeFiles mendahului halaman catch-all App Router. Health, auth, dan
            // handbook dan projects dikecualikan eksplisit agar rute yang sudah dimigrasi
            // selalu menang atas proxy. `handbookx`/`projectsx`/`healthx` sengaja TETAP ter-proxy.
            beforeFiles: [
              {
                source: DEV_API_REWRITE_SOURCE,
                destination: 'http://127.0.0.1:3001/api/:path',
              },
            ],
          };
        },
      }
    : {}),
};

export default nextConfig;
