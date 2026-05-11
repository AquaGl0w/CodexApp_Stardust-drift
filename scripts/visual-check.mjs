import { chromium, devices } from "@playwright/test";
import { spawn, spawnSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const port = Number(process.env.VISUAL_CHECK_PORT ?? 4173);
const url = `http://127.0.0.1:${port}`;
const edgePath = process.env.PLAYWRIGHT_EDGE_PATH ?? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const screenshotDir = resolve("test-results", "visual-check");
const actionTimeout = 10_000;

const server = spawn(
  process.execPath,
  ["node_modules/vite/bin/vite.js", "preview", "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
  {
    cwd: process.cwd(),
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  },
);

let serverExitCode = null;
server.once("exit", (code) => {
  serverExitCode = code;
});

server.stdout.on("data", (chunk) => {
  if (process.env.VISUAL_CHECK_VERBOSE) process.stdout.write(chunk);
});

server.stderr.on("data", (chunk) => {
  if (process.env.VISUAL_CHECK_VERBOSE) process.stderr.write(chunk);
});

async function waitForServer() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (serverExitCode !== null) throw new Error(`Vite preview exited early with code ${serverExitCode}`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // サーバー起動待ちなので、短く待って再試行します。
    }
    await delay(250);
  }
  throw new Error("Vite preview did not become ready in time");
}

async function stopServer() {
  if (serverExitCode !== null) return;
  server.kill();
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (serverExitCode !== null) return;
    await delay(100);
  }
  if (process.platform === "win32" && server.pid) {
    spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore" });
  }
}

async function verifyScenario(browser, scenario) {
  console.log(`visual-check: ${scenario.name} を確認中...`);
  const context = await browser.newContext(scenario.use);
  const page = await context.newPage();
  page.setDefaultTimeout(actionTimeout);
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: actionTimeout });

  await page.getByRole("heading", { name: "星屑ドリフト" }).waitFor({ state: "visible" });
  await page.getByText("星屑を拾え").waitFor({ state: "visible" });
  await page.locator("canvas").waitFor({ state: "visible" });

  await page.waitForTimeout(500);
  const canvasBox = await page.locator("canvas").boundingBox();
  if (!canvasBox || canvasBox.width < 240 || canvasBox.height < 240) {
    throw new Error(`${scenario.name}: 3Dキャンバスの表示サイズが小さすぎます ${JSON.stringify(canvasBox)}`);
  }

  await page.getByRole("button", { name: "ドリフト開始" }).click();
  await page.getByText("DRIFT RUN").waitFor({ state: "visible" });

  const viewport = page.viewportSize();
  if (viewport) {
    const y = Math.round(viewport.height * 0.5);
    await page.mouse.move(Math.round(viewport.width * 0.5), y);
    await page.mouse.down();
    await page.mouse.move(Math.round(viewport.width * 0.78), Math.round(viewport.height * 0.36), { steps: 10 });
    await page.mouse.move(Math.round(viewport.width * 0.28), Math.round(viewport.height * 0.62), { steps: 14 });
    await page.mouse.up();
  }

  await page.waitForTimeout(1200);
  await page.getByText("航行率").waitFor({ state: "visible" });
  await page.screenshot({ path: resolve(screenshotDir, `${scenario.name}.png`), fullPage: true });
  await context.close();
}

async function main() {
  let browser = null;
  try {
    await mkdir(screenshotDir, { recursive: true });
    await waitForServer();

    browser = await chromium.launch({
      executablePath: edgePath,
      headless: true,
    });

    await verifyScenario(browser, {
      name: "desktop",
      use: { viewport: { width: 1280, height: 800 } },
    });
    await verifyScenario(browser, {
      name: "mobile",
      use: { ...devices["Pixel 5"] },
    });

    console.log("visual-check: desktop/mobile の表示確認に成功しました。");
  } finally {
    if (browser) await browser.close();
    await stopServer();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
