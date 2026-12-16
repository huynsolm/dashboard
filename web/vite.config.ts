import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': {
        target: process.env.API_TARGET ?? 'http://127.0.0.1:3080', // 테스트에서 다른 포트를 쓸 때만 바꾼다
        changeOrigin: false, // 문자열 단축형은 true라서 Host가 3080으로 바뀌고 CSRF 검사에 걸렸다
        // 혹시 Host가 바뀌어도 브라우저가 본 주소를 X-Forwarded-Host로 함께 알려 준다.
        // 서버의 CSRF 검사가 Origin(5173)과 비교할 수 있게 하려는 것(서버는 루프백 프록시만 믿는다).
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq, req) => {
            if (req.headers.host) proxyReq.setHeader('x-forwarded-host', req.headers.host);
            proxyReq.setHeader('x-forwarded-proto', 'http');
          });
        },
      },
    },
  },
  build: { outDir: 'dist', sourcemap: false },
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
    env: { TZ: 'UTC' },
  },
});
