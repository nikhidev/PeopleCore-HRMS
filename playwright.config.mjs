import {defineConfig} from "@playwright/test";
export default defineConfig({testDir:"./e2e",use:{baseURL:process.env.HR_WEB_URL??"http://127.0.0.1:44080"},reporter:"list"});
