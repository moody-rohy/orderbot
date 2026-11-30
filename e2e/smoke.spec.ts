import { expect, test, type Page } from "@playwright/test";

const bot = (page: Page) => page.getByTestId("bot-message");

async function tapButton(page: Page, name: string | RegExp) {
  await page.getByTestId("chat-log").getByRole("button", { name }).last().click();
}

async function login(page: Page) {
  await page.goto("/login");
  await expect(page.getByLabel("Business ID")).toHaveValue("mamak-corner-bukit-jalil");
  await page.getByLabel("Password").fill("demo1234");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
}

test("customer orders in the simulator → owner sees it live → customer gets the status update", async ({ browser }) => {
  const context = await browser.newContext();
  const customer = await context.newPage();
  const owner = await context.newPage();

  await login(owner);

  await customer.goto("/demo");
  await expect(bot(customer).first()).toContainText("Mamak Corner @ Bukit Jalil");
  await tapButton(customer, "English");
  await tapButton(customer, /View menu/);
  await tapButton(customer, "Drinks");
  await tapButton(customer, /Teh Tarik · RM 2.50/);
  await tapButton(customer, /Add more items/);
  await tapButton(customer, /Iced Milo/);
  await tapButton(customer, /Checkout/);
  await tapButton(customer, /Pickup/);
  await customer.getByLabel("Message").fill("Moody");
  await customer.getByLabel("Send").click();
  await customer.getByLabel("Message").fill("012-345 6789");
  await customer.getByLabel("Send").click();
  await expect(bot(customer).last()).toContainText("Total: RM 6.00");
  await tapButton(customer, /Confirm order/);
  await expect(bot(customer).last()).toContainText(/Order #\d+ received/);
  const orderNo = (await bot(customer).last().textContent())!.match(/#(\d+)/)![1];

  const card = owner.locator(`[data-order-number="${Number(orderNo)}"]`);
  await expect(card).toBeVisible({ timeout: 10_000 }); // arrives via live polling, no reload
  await expect(card).toContainText("Moody");
  await expect(card.getByTestId("order-status")).toHaveText("New");

  await card.getByRole("button", { name: "Start preparing" }).click();
  await expect(card.getByTestId("order-status")).toHaveText("Preparing");

  await expect(bot(customer).last()).toContainText(`Update on order #${orderNo}`, { timeout: 10_000 });
  await expect(bot(customer).last()).toContainText("Being prepared");
  await context.close();
});

test("dashboard pages: menu sold-out toggle, stats, settings, CSV export", async ({ page }) => {
  await login(page);

  await page.getByRole("link", { name: "Menu" }).click();
  const row = page.getByTestId("menu-item").filter({ hasText: "Roti Tissue" });
  await row.getByTestId("toggle-sold-out").click();
  await expect(row.getByTestId("toggle-sold-out")).toHaveText("Sold out");
  await row.getByTestId("toggle-sold-out").click();
  await expect(row.getByTestId("toggle-sold-out")).toHaveText("Available");

  await page.getByRole("link", { name: "Stats" }).click();
  await expect(page.getByRole("img", { name: "Revenue for the last 7 days" })).toBeVisible();
  await expect(page.getByText("Top 5 items")).toBeVisible();

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByLabel("Business name")).toHaveValue("Mamak Corner @ Bukit Jalil");

  const csv = await page.request.get("/api/orders/export");
  expect(csv.status()).toBe(200);
  expect(await csv.text()).toContain("Order,Created (MYT),Status");
});

test("dashboard requires login", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Wrong business ID or password.")).toBeVisible();
});
