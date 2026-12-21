/** With Fystack settlement off (the default), the desk and the API are as before. */
import { expect, test } from "@playwright/test";

test("Fystack off: no settlement panel and no Fystack routes", async ({ page, request }) => {
  await page.goto("/merchant");
  await expect(page.getByRole("heading", { name: "Front desk", exact: true })).toBeVisible();
  await expect(page.getByTestId("fystack-panel")).toHaveCount(0);
  await expect(page.getByTestId("settlement-link")).toHaveCount(0);
  await page.goto("/merchant/settlement");
  await expect(page.getByTestId("settlement-off")).toBeVisible();
  await expect(page.getByTestId("fystack-panel")).toHaveCount(0);
  expect((await request.get("/api/fystack/wallet")).status()).toBe(404);
  expect((await request.post("/api/fystack/webhook", { data: {} })).status()).toBe(404);
});
