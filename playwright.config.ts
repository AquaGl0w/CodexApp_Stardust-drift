import { defineConfig, devices } from "@playwright/test";

const edgePath = process.env.PLAYWRIGHT_EDGE_PATH ?? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

export default defineConfig({
  testDir: "./tests",
  timeout: 30_000,
  use: {
    launchOptions: {
      executablePath: edgePath,
    },
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "desktop-edge",
      use: { viewport: { width: 1280, height: 800 } },
    },
    {
      name: "mobile-edge",
      use: { ...devices["Pixel 5"] },
    },
  ],
});
