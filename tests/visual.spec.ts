import { expect, test } from "@playwright/test";

const gameUrl = process.env.PLAYWRIGHT_TEST_URL ?? "http://127.0.0.1:4173";

test("星屑ドリフトの初期画面が表示される", async ({ page }) => {
  await page.goto(gameUrl);
  await expect(page.getByRole("heading", { name: "星屑ドリフト" })).toBeVisible();
  await expect(page.getByText("星屑を拾え")).toBeVisible();
  await expect(page.locator("canvas")).toBeVisible();
});

test("スタート操作でラン状態に入る", async ({ page }) => {
  await page.goto(gameUrl);
  await page.getByRole("button", { name: "ドリフト開始" }).click();
  await expect(page.getByText("DRIFT RUN")).toBeVisible();
  await expect(page.getByText("航行率")).toBeVisible();
});
