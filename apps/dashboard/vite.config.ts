import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiTarget = env.VITE_API_PROXY_TARGET || 'https://crm.dulcetentaciongt.com';
  return {
    plugins: [react()],
    server: {
      port: 5174,
      proxy: Object.fromEntries(['/auth', '/conversations', '/orders', '/admin', '/agent'].map((path) => [
        path,
        { target: apiTarget, changeOrigin: true, secure: true },
      ])),
    },
  };
});
