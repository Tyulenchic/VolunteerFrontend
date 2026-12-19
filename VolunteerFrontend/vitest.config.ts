import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: ['src/test/setup.ts'],
    // Testomat.io (реестр TEST-9): только при заданном ключе TESTOMATIO; пакет ставится в CI через npm i --no-save.
    reporters: process.env.TESTOMATIO ? ['default', '@testomatio/reporter/vitest'] : ['default'],
  },
});
