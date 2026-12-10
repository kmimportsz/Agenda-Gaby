import {defineConfig} from '@playwright/test';
export default defineConfig({
  testDir:'./tests',
  testMatch:'*.spec.js',
  workers:1,
  timeout:45000,
  use:{baseURL:'http://localhost:4178',launchOptions:process.env.AGENDA_CHROMIUM_PATH?{executablePath:process.env.AGENDA_CHROMIUM_PATH}:{}},
  webServer:{command:'npm run build && npm run preview -- --host localhost --port 4178 --strictPort --bypass-lock',url:'http://localhost:4178',reuseExistingServer:false},
});
