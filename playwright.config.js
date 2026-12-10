import {defineConfig} from '@playwright/test';
export default defineConfig({
  testDir:'./tests',
  testMatch:'*.spec.js',
  workers:1,
  timeout:45000,
  use:{baseURL:'http://localhost:4178',launchOptions:process.env.AGENDA_CHROMIUM_PATH?{executablePath:process.env.AGENDA_CHROMIUM_PATH}:{}},
  webServer:{command:'npm run build && node tests/browser-server.mjs',url:'http://localhost:4178',reuseExistingServer:false,
    env:{VITE_SUPABASE_URL:'http://localhost:4178',VITE_SUPABASE_KEY:'test-only-no-credentials'}},
});
