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
  await expect(bot(customer).last()).toContainText("Temperature");
  await tapButton(customer, /Ice \(\+RM 0.50\)/);
  await expect(bot(customer).last()).toContainText("Sugar");
  await tapButton(customer, "Less sweet");
  await expect(bot(customer).last()).toContainText("Added Teh Tarik (Ice, Less sweet)");
  await tapButton(customer, /Add more items/);
  await tapButton(customer, /Iced Milo/);
  await tapButton(customer, /Checkout/);
  await tapButton(customer, /Pickup/);
  await customer.getByLabel("Message").fill("Moody");
  await customer.getByLabel("Send").click();
  await customer.getByLabel("Message").fill("012-345 6789");
  await customer.getByLabel("Send").click();
  await expect(bot(customer).last()).toContainText("Add a note for the kitchen?");
  await customer.getByLabel("Message").fill("Less ice please");
  await customer.getByLabel("Send").click();
  await expect(bot(customer).last()).toContainText("📝 Note: Less ice please");
  await expect(bot(customer).last()).toContainText("Total: RM 6.50");
  await tapButton(customer, /Confirm order/);
  await expect(bot(customer).last()).toContainText(/Order #\d+ received/);
  const orderNo = (await bot(customer).last().textContent())!.match(/#(\d+)/)![1];

  const card = owner.locator(`[data-order-number="${Number(orderNo)}"]`);
  await expect(card).toBeVisible({ timeout: 10_000 }); // arrives via live polling, no reload
  await expect(card).toContainText("Moody");
  await expect(card).toContainText("Teh Tarik (Ice, Less sweet)");
  await expect(card.getByTestId("order-note")).toHaveText("Less ice please");
  await expect(card.getByTestId("order-status")).toHaveText("New");

  await card.getByRole("button", { name: "Start preparing" }).click();
  await expect(card.getByTestId("order-status")).toHaveText("Preparing");

  await expect(bot(customer).last()).toContainText(`Update on order #${orderNo}`, { timeout: 10_000 });
  await expect(bot(customer).last()).toContainText("Being prepared");

  // Returning customer: Order again rebuilds the cart, then they cancel the new order themselves.
  await tapButton(customer, /Main menu/);
  await tapButton(customer, /Order again/);
  await expect(bot(customer).nth(-2)).toContainText(`Your last order (#${orderNo}) is in the cart`);
  await expect(bot(customer).last()).toContainText("Teh Tarik (Ice, Less sweet)");
  await tapButton(customer, /Checkout/);
  await tapButton(customer, /Pickup/);
  await tapButton(customer, /Skip/);
  await tapButton(customer, /Confirm order/);
  await expect(bot(customer).last()).toContainText(/Order #\d+ received/);
  const againNo = (await bot(customer).last().textContent())!.match(/#(\d+)/)![1];
  await tapButton(customer, /Track my order/);
  await tapButton(customer, /Cancel order/);
  await tapButton(customer, "Yes, cancel it");
  await expect(bot(customer).last()).toContainText(`Order #${againNo} is cancelled`);
  await owner.getByTestId("filter-cancelled").click(); // cancelled orders leave the kitchen rail
  await expect(owner.locator(`[data-order-number="${Number(againNo)}"]`).getByTestId("order-status")).toHaveText("Cancelled", {
    timeout: 10_000,
  });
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

  // Item options: Teh Tarik's choices, with a sold-out toggle per option.
  const teh = page.getByTestId("menu-item").filter({ hasText: "Teh Tarik" });
  await teh.getByTestId("toggle-options").click();
  const temperature = teh.getByTestId("option-group").filter({ hasText: "Temperature" });
  await expect(temperature).toContainText("Required · pick 1");
  const ice = temperature.getByTestId("option-row").filter({ hasText: "Ice" });
  await expect(ice).toContainText("+RM 0.50");
  await ice.getByRole("button", { name: "Available" }).click();
  await expect(ice.getByRole("button", { name: "Sold out" })).toBeVisible();
  await ice.getByRole("button", { name: "Sold out" }).click();
  await expect(ice.getByRole("button", { name: "Available" })).toBeVisible();
  await expect(teh.getByTestId("option-group").filter({ hasText: "Sugar" })).toContainText("Less sweet");

  // Menu photo by link (local mode has no upload), then removed again.
  const tissue = page.getByTestId("menu-item").filter({ hasText: "Roti Tissue" });
  await tissue.getByRole("button", { name: "Edit Roti Tissue" }).click();
  await page.getByLabel("Photo link").fill("/demo-duitnow-qr.svg");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(tissue.getByTestId("item-photo")).toBeVisible();
  await tissue.getByRole("button", { name: "Edit Roti Tissue" }).click();
  await page.getByLabel("Photo link").fill("");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(tissue.getByTestId("item-photo")).toHaveCount(0);

  await page.getByRole("link", { name: "Stats" }).click();
  await expect(page.getByRole("img", { name: "Revenue for the last 7 days" })).toBeVisible();
  await expect(page.getByText("Top 5 this week")).toBeVisible();
  await expect(page.getByTestId("insights")).toContainText("Repeat customers");
  await expect(page.getByTestId("insight-orders")).not.toHaveText("0");
  await expect(page.getByTestId("insights").getByTestId("heatmap")).toBeVisible();

  // Monthly report (Premium): this month has the seeded demo orders.
  await page.getByRole("link", { name: "Monthly report" }).click();
  await expect(page.getByRole("heading", { name: /Sales report/ })).toBeVisible();
  await expect(page.getByTestId("report-orders")).not.toHaveText("0");
  await expect(page.getByTestId("report-heatmap")).toBeVisible();
  const heading = await page.getByRole("heading", { name: /Sales report/ }).textContent();
  await page.getByRole("link", { name: /^← / }).click();
  await expect(page).toHaveURL(/month=[0-9]{4}-[0-9]{2}/);
  await expect(page.getByRole("heading", { name: /Sales report/ })).not.toHaveText(heading!);

  // QR poster: the local demo has no bot or WhatsApp number, so it previews the web chat link.
  await page.getByRole("link", { name: "Poster" }).click();
  await expect(page.getByTestId("poster-preview")).toBeVisible();
  await expect(page.getByTestId("poster")).toContainText("Order here");
  await expect(page.getByTestId("poster")).toContainText("Pesan di sini");
  await expect(page.getByTestId("poster-code")).toHaveCount(1);
  await expect(page.getByRole("img", { name: /QR code for .*\/demo\?tenant=mamak-corner-bukit-jalil/ })).toBeVisible();
  await page.getByRole("link", { name: "A5" }).click();
  await expect(page).toHaveURL(/size=a5/);
  await expect(page.getByRole("button", { name: "Print" })).toBeVisible();

  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await expect(page.getByLabel("Business name")).toHaveValue("Mamak Corner @ Bukit Jalil");
  await expect(page.getByLabel("Open 24 hours, every day (ignore the times below)")).toBeChecked();
  await expect(page.getByLabel("Minimum order (RM)")).toHaveValue("0.00");
  await expect(page.getByLabel("Free delivery from (RM)")).toHaveValue("0.00");
  // The local demo has no bot token, so the alerts card explains what to do first.
  await expect(page.getByTestId("owner-alerts")).toContainText("Connect your Telegram bot first");

  // Busy-hour switch on the orders page.
  await page.getByRole("link", { name: "Orders" }).click();
  await expect(page.getByTestId("ordering-status")).toHaveText("🟢 Taking orders");
  await page.getByTestId("pause-orders").click();
  await expect(page.getByTestId("ordering-status")).toContainText("Orders paused");
  await page.getByTestId("pause-orders").click();
  await expect(page.getByTestId("ordering-status")).toHaveText("🟢 Taking orders");

  const csv = await page.request.get("/api/orders/export");
  expect(csv.status()).toBe(200);
  expect(await csv.text()).toContain("Order,Created (MYT),Status");
});

test("dashboard requires login", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Password").fill("wrong-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Wrong business ID, username or password.")).toBeVisible();
});

test("admin creates a new shop and its owner can sign in", async ({ page }) => {
  await page.goto("/admin");
  await page.getByLabel("Admin password").fill("e2e-admin-password");
  await page.getByRole("button", { name: "Open admin" }).click();
  await expect(page.getByRole("heading", { name: "Add a shop" })).toBeVisible();
  await expect(page.getByTestId("admin-alerts")).toContainText("Recent problems");

  await page.getByLabel("Shop name").fill("Kedai Makan Ali");
  await page.getByRole("button", { name: "Add shop" }).click();
  const receipt = page.getByRole("status");
  await expect(receipt).toContainText("Kedai Makan Ali is ready");
  await expect(page.getByRole("cell", { name: "kedai-makan-ali" })).toBeVisible();
  const password = (await receipt.locator("p.truncate").nth(2).textContent())!.trim();

  // New shops start on a Kedai trial; the admin suspends this one.
  const row = page.getByTestId("client-row").filter({ hasText: "kedai-makan-ali" });
  await expect(row.getByTestId("edit-plan")).toHaveText("Kedai · trial, 14d left");
  await row.getByTestId("edit-plan").click();
  await page.getByLabel("Status").selectOption("suspended");
  await page.getByLabel("Billing note").fill("Unpaid Dec");
  await page.getByRole("button", { name: "Save plan" }).click();
  await expect(page.getByTestId("billing-notice")).toHaveText("Saved.");
  await expect(row.getByTestId("edit-plan")).toHaveText("Kedai · Suspended");

  // Support login: a red banner, ended by the admin, and both ends are in the audit log.
  const other = page.getByTestId("client-row").filter({ hasText: "mamak-corner" });
  await expect(other).toContainText("RM ");
  await other.getByRole("button", { name: "Open as shop" }).click();
  await expect(page.getByTestId("support-banner")).toContainText("viewing Mamak Corner @ Bukit Jalil");
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  await page.getByRole("button", { name: "End support login" }).click();
  await expect(page.getByTestId("audit-log")).toContainText("Opened dashboard");
  await expect(page.getByTestId("audit-log")).toContainText("Ended support login");
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);

  await page.goto("/login");
  await page.getByLabel("Business ID").fill("kedai-makan-ali");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  await expect(page.getByRole("banner")).toContainText("Kedai Makan Ali");
  await expect(page.getByTestId("plan-banner")).toContainText("This shop is suspended");
});

test("DuitNow QR: customer sends a payment screenshot, owner views it and marks paid", async ({ browser }) => {
  const context = await browser.newContext();
  const owner = await context.newPage();
  const customer = await context.newPage();
  await login(owner);

  // Owner switches on payment proof (the demo shop already has a sample QR).
  await owner.getByRole("link", { name: "Settings" }).click();
  await expect(owner.getByLabel("QR image link")).toHaveValue("/demo-duitnow-qr.svg");
  const proofSwitch = owner.getByRole("checkbox", { name: /ask customers for a payment screenshot/ });
  await proofSwitch.click();
  await owner.getByRole("button", { name: "Save settings" }).click();
  await expect(owner.getByText("Settings saved.")).toBeVisible();

  try {
    await customer.goto("/demo");
    await tapButton(customer, "English");
    await tapButton(customer, /View menu/);
    await tapButton(customer, "Drinks");
    await tapButton(customer, /Iced Milo/);
    await tapButton(customer, /Checkout/);
    await tapButton(customer, /Pickup/);
    await customer.getByLabel("Message").fill("Aisyah");
    await customer.getByLabel("Send").click();
    await customer.getByLabel("Message").fill("012-345 6789");
    await customer.getByLabel("Send").click();
    await tapButton(customer, /Skip/);
    await tapButton(customer, /Confirm order/);
    await expect(bot(customer).last()).toContainText("by scanning this DuitNow QR");
    await expect(bot(customer).last().getByTestId("chat-image")).toBeVisible();
    const orderNo = (await bot(customer).last().textContent())!.match(/#(\d+)/)![1];

    // A tiny valid PNG as the "screenshot".
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    );
    await customer.getByLabel("Attach a photo").setInputFiles({ name: "transfer.png", mimeType: "image/png", buffer: png });
    await expect(bot(customer).last()).toContainText("was sent to the shop");

    await owner.getByRole("link", { name: "Orders" }).click();
    const card = owner.locator(`[data-order-number="${Number(orderNo)}"]`);
    await expect(card.getByTestId("payment-status")).toHaveText("Proof sent", { timeout: 10_000 });
    const receipt = await owner.request.get((await card.getByRole("link", { name: "View receipt" }).getAttribute("href"))!);
    expect(receipt.status()).toBe(200);
    expect(receipt.headers()["content-type"]).toBe("image/png");

    await card.getByRole("button", { name: "Mark paid" }).click();
    await expect(card.getByTestId("payment-status")).toHaveText("Paid");
    await expect(bot(customer).last()).toContainText(`Payment received for order #${orderNo}`, { timeout: 10_000 });

    await owner.getByRole("link", { name: "Stats" }).click();
    await owner.getByRole("link", { name: "Paid only" }).click();
    await expect(owner).toHaveURL(/paid=1/);
  } finally {
    await owner.getByRole("link", { name: "Settings" }).click();
    await owner.getByRole("checkbox", { name: /ask customers for a payment screenshot/ }).click();
    await owner.getByRole("button", { name: "Save settings" }).click();
    await expect(owner.getByText("Settings saved.")).toBeVisible();
    await context.close();
  }
});

test("staff login: orders and sold-out only, owner pages and exports refused", async ({ page }) => {
  await login(page);
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  const card = page.getByTestId("staff-card");
  const username = `kasir-${Date.now() % 1_000_000}`;
  await card.getByLabel("Staff username").fill(username);
  await card.getByRole("button", { name: "Add" }).click();
  const creds = (await card.getByTestId("staff-password").textContent())!.trim();
  const password = creds.split(" / ")[1];
  await expect(card.getByTestId("staff-row").filter({ hasText: username })).toBeVisible();
  await page.getByRole("button", { name: /log out/i }).click();

  await page.getByLabel("Business ID").fill("mamak-corner-bukit-jalil");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Orders" })).toBeVisible();
  await expect(page.getByTestId("staff-badge")).toContainText(username);
  await expect(page.getByText("Revenue today")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Export CSV" })).toHaveCount(0);
  const nav = page.getByRole("navigation");
  await expect(nav.getByRole("link", { name: "Settings" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Stats" })).toHaveCount(0);

  // The server refuses, not just the UI.
  await page.goto("/dashboard/settings");
  await expect(page).toHaveURL(/\/dashboard$/);
  expect((await page.request.get("/api/orders/export")).status()).toBe(403);
  expect((await page.request.get("/api/orders")).status()).toBe(200);

  // Menu: sold-out toggles only.
  await nav.getByRole("link", { name: "Menu" }).click();
  await expect(page.getByText("Add a category")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit Roti Tissue" })).toHaveCount(0);
  const tissue = page.getByTestId("menu-item").filter({ hasText: "Roti Tissue" });
  await tissue.getByTestId("toggle-sold-out").click();
  await expect(tissue.getByTestId("toggle-sold-out")).toHaveText("Sold out");
  await tissue.getByTestId("toggle-sold-out").click();
  await expect(tissue.getByTestId("toggle-sold-out")).toHaveText("Available");
});

test("installable dashboard: manifest, icons, sound prompt and a 375 px orders page", async ({ page }) => {
  const manifest = await (await page.request.get("/manifest.webmanifest")).json();
  expect(manifest).toMatchObject({ display: "standalone", start_url: "/dashboard" });
  for (const icon of manifest.icons) {
    const res = await page.request.get(icon.src);
    expect(res.headers()["content-type"]).toContain("image/png");
  }

  await page.setViewportSize({ width: 375, height: 812 });
  // Headless browsers allow audio; behave like a phone that blocks it until a tap.
  await page.addInitScript(() => {
    const Original = window.AudioContext;
    window.AudioContext = class extends Original {
      constructor(options?: AudioContextOptions) {
        super(options);
        void this.suspend();
      }
    };
  });
  await login(page);
  // Browsers keep audio suspended until a tap, so the page asks for one.
  const prompt = page.getByTestId("enable-sound");
  await expect(prompt).toBeVisible();
  await prompt.click();
  await expect(prompt).toHaveCount(0);
  // Nothing wider than a phone screen.
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test("Bahasa Melayu: customer orders in BM and gets the status update in BM", async ({ browser }) => {
  const context = await browser.newContext();
  const customer = await context.newPage();
  const owner = await context.newPage();
  await login(owner);

  await customer.goto("/demo");
  await tapButton(customer, "Bahasa Melayu");
  await tapButton(customer, /Lihat menu/);
  await tapButton(customer, "Minuman");
  await tapButton(customer, /Teh Tarik · RM 2.50/);
  await expect(bot(customer).last()).toContainText("Suhu");
  await tapButton(customer, "Panas");
  await expect(bot(customer).last()).toContainText("Gula");
  await tapButton(customer, "Kurang manis");
  await expect(bot(customer).last()).toContainText("Teh Tarik (Panas, Kurang manis) ditambah");
  await tapButton(customer, /Teruskan pesanan/);
  await tapButton(customer, /Ambil sendiri/);
  await customer.getByLabel("Message").fill("Aisyah");
  await customer.getByLabel("Send").click();
  await customer.getByLabel("Message").fill("012-345 6789");
  await customer.getByLabel("Send").click();
  await tapButton(customer, /Langkau/);
  await expect(bot(customer).last()).toContainText("Ringkasan pesanan");
  await tapButton(customer, /Sahkan pesanan/);
  await expect(bot(customer).last()).toContainText(/Pesanan #\d+ diterima/);
  const orderNo = (await bot(customer).last().textContent())!.match(/#(\d+)/)![1];

  const card = owner.locator(`[data-order-number="${Number(orderNo)}"]`);
  await expect(card).toBeVisible({ timeout: 10_000 });
  await card.getByRole("button", { name: "Start preparing" }).click();
  await expect(bot(customer).last()).toContainText(`Kemas kini pesanan #${orderNo}`, { timeout: 10_000 });
  await expect(bot(customer).last()).toContainText("Sedang disediakan");
  await context.close();
});

test("中文: owner turns Mandarin on, customer picks it and orders (names fall back to English)", async ({ browser }) => {
  const context = await browser.newContext();
  const customer = await context.newPage();
  const owner = await context.newPage();
  await login(owner);

  const zh = async (on: boolean) => {
    await owner.goto("/dashboard/settings");
    const box = owner.getByRole("checkbox", { name: /中文/ });
    if ((await box.isChecked()) !== on) await box.click();
    await owner.getByRole("button", { name: "Save settings" }).click();
    await expect(owner.getByText("Settings saved.")).toBeVisible();
  };

  await zh(true);
  try {
    await customer.goto("/demo");
    await tapButton(customer, "中文");
    await tapButton(customer, /查看菜单/);
    await tapButton(customer, "Drinks"); // no nameZh in the demo menu → English
    await tapButton(customer, /Iced Milo/);
    await tapButton(customer, /结账/);
    await tapButton(customer, /自取/);
    await customer.getByLabel("Message").fill("Wei Ling");
    await customer.getByLabel("Send").click();
    await customer.getByLabel("Message").fill("012-345 6789");
    await customer.getByLabel("Send").click();
    await tapButton(customer, /跳过/);
    await tapButton(customer, /确认订单/);
    await expect(bot(customer).last()).toContainText(/订单 #\d+ 已收到/);
  } finally {
    await zh(false);
    await context.close();
  }
});

test("menu options: owner adds a choice to an item and the customer must pick it", async ({ browser }) => {
  const context = await browser.newContext();
  const owner = await context.newPage();
  const customer = await context.newPage();
  await login(owner);
  await owner.getByRole("link", { name: "Menu" }).click();

  await owner.getByRole("button", { name: "Options for Iced Milo" }).click();
  await owner.getByLabel("Choice name (English)").last().fill("Ice level");
  await owner.getByLabel("Choice name (BM)").last().fill("Tahap ais");
  await owner.getByRole("button", { name: "Add choice" }).last().click();
  const group = owner.getByTestId("option-group").filter({ hasText: "Ice level" });
  await expect(group).toBeVisible();
  for (const [en, ms] of [["Less ice", "Kurang ais"], ["No ice", "Tanpa ais"]]) {
    await group.getByLabel("Option name (English)").fill(en);
    await group.getByLabel("Option name (BM)").fill(ms);
    await group.getByRole("button", { name: "Add option" }).click();
    await expect(group.getByRole("button", { name: `Edit ${en}` })).toBeVisible();
  }

  try {
    await customer.goto("/demo");
    await tapButton(customer, "English");
    await tapButton(customer, /View menu/);
    await tapButton(customer, "Drinks");
    await tapButton(customer, /Iced Milo/);
    await expect(bot(customer).last()).toContainText("Ice level");
    await tapButton(customer, "No ice");
    await expect(bot(customer).last()).toContainText("Added Iced Milo (No ice)");
  } finally {
    owner.once("dialog", (d) => void d.accept());
    await group.getByRole("button", { name: "Delete Ice level" }).click();
    await expect(group).toHaveCount(0);
    await context.close();
  }
});

test("orders board: search by number and filter by day", async ({ page }) => {
  await login(page);
  await page.getByTestId("filter-all").click();
  const slips = page.getByTestId("orders-grid").locator("[data-order-number]");
  const total = await slips.count();
  expect(total).toBeGreaterThan(1);

  await page.getByLabel("Search orders").fill("1060");
  await expect(slips).toHaveCount(1);
  await expect(page.locator('[data-order-number="1060"]')).toBeVisible();

  await page.getByLabel("Search orders").fill("no such customer");
  await expect(slips).toHaveCount(0);

  await page.getByRole("button", { name: "Clear" }).click();
  await expect(slips).toHaveCount(total);
  await page.getByLabel("Day").selectOption({ label: "Today" });
  const today = await slips.count();
  expect(today).toBeLessThan(total);

  // Kitchen print: the slip page opens on its own, sized for an 80 mm printer.
  const href = await slips.first().getByTestId("print-slip-link").getAttribute("href");
  await page.goto(href!);
  await expect(page.getByTestId("print-slip")).toContainText("RM");
});

test("dashboard language switch: BM and back to EN", async ({ page }) => {
  await login(page);
  await page.getByTestId("dash-lang-ms").click();
  await expect(page.getByText("Pesanan hari ini")).toBeVisible();
  await expect(page.getByRole("link", { name: "Tetapan" })).toBeVisible();
  await page.reload();
  await expect(page.getByText("Pesanan hari ini")).toBeVisible(); // remembered
  await page.getByTestId("dash-lang-en").click();
  await expect(page.getByText("Orders today")).toBeVisible();
});

test("promo code: owner adds one, customer types it, the slip shows the discount", async ({ browser }) => {
  const context = await browser.newContext();
  const owner = await context.newPage();
  const customer = await context.newPage();
  await login(owner);
  await owner.getByRole("link", { name: "Settings", exact: true }).click();
  await owner.getByTestId("promo-codes").fill("RAYA10 ten percent");
  await owner.getByRole("button", { name: "Save settings" }).click();
  await expect(owner.getByText(/write it like RAYA10 10%/)).toBeVisible(); // bad line refused
  await owner.getByTestId("promo-codes").fill("raya10 10%");
  await owner.getByRole("button", { name: "Save settings" }).click();
  await expect(owner.getByText("Settings saved.")).toBeVisible();

  try {
    await customer.goto("/demo");
    await tapButton(customer, "English");
    await tapButton(customer, /View menu/);
    await tapButton(customer, "Drinks");
    await tapButton(customer, /Iced Milo/);
    await tapButton(customer, /Checkout/);
    await tapButton(customer, /Pickup/);
    await customer.getByLabel("Message").fill("Promo Test");
    await customer.getByLabel("Send").click();
    await customer.getByLabel("Message").fill("012-345 6789");
    await customer.getByLabel("Send").click();
    await tapButton(customer, /Skip/);
    await tapButton(customer, /Promo code/);
    await customer.getByLabel("Message").fill("RAYA10");
    await customer.getByLabel("Send").click();
    await expect(bot(customer).last()).toContainText("RAYA10: -RM");
    await tapButton(customer, /Confirm order/);
    await expect(bot(customer).last()).toContainText(/Order #\d+ received/);
    const orderNo = Number((await bot(customer).last().textContent())!.match(/#(\d+)/)![1]);
    await owner.getByRole("link", { name: "Orders", exact: true }).click();
    await expect(owner.locator(`[data-order-number="${orderNo}"]`).getByTestId("order-discount")).toContainText("RAYA10");
  } finally {
    await owner.getByRole("link", { name: "Settings", exact: true }).click();
    await owner.getByTestId("promo-codes").fill("");
    await owner.getByRole("button", { name: "Save settings" }).click();
    await expect(owner.getByText("Settings saved.")).toBeVisible();
    await context.close();
  }
});

test("stock count: the last portion sells the item out", async ({ browser }) => {
  const context = await browser.newContext();
  const owner = await context.newPage();
  const customer = await context.newPage();
  await login(owner);
  await owner.getByRole("link", { name: "Menu", exact: true }).click();
  const milo = owner.getByTestId("menu-item").filter({ hasText: "Iced Milo" }).first();
  await milo.getByRole("button", { name: "Edit Iced Milo" }).click();
  await owner.getByTestId("item-stock-edit").fill("1");
  await owner.getByRole("button", { name: "Save", exact: true }).click();
  await expect(milo.getByTestId("item-stock-left")).toHaveText("1 left");

  try {
    await customer.goto("/demo");
    await tapButton(customer, "English");
    await tapButton(customer, /View menu/);
    await tapButton(customer, "Drinks");
    await tapButton(customer, /Iced Milo/);
    await tapButton(customer, /➕ Iced Milo/);
    await expect(bot(customer).last()).toContainText("only 1 × Iced Milo left");
    await tapButton(customer, /cart/i);
    await tapButton(customer, /Checkout/);
    await tapButton(customer, /Pickup/);
    await customer.getByLabel("Message").fill("Stock Test");
    await customer.getByLabel("Send").click();
    await customer.getByLabel("Message").fill("012-345 6789");
    await customer.getByLabel("Send").click();
    await tapButton(customer, /Skip/);
    await tapButton(customer, /Confirm order/);
    await expect(bot(customer).last()).toContainText(/Order #\d+ received/);

    await owner.reload();
    await expect(milo.getByTestId("item-stock-left")).toHaveText("0 left");
    await expect(milo.getByRole("button", { name: "Sold out" })).toBeVisible();
  } finally {
    await milo.getByRole("button", { name: "Edit Iced Milo" }).click();
    await owner.getByTestId("item-stock-edit").fill("");
    await owner.getByLabel("Sold out").uncheck();
    await owner.getByRole("button", { name: "Save", exact: true }).click();
    await expect(milo.getByTestId("item-stock-left")).toHaveCount(0);
    await context.close();
  }
});

test("public menu page: prices and sold-out items, no login needed", async ({ page }) => {
  await page.goto("/m/mamak-corner-bukit-jalil");
  await expect(page.getByRole("heading", { name: "Mamak Corner @ Bukit Jalil" })).toBeVisible();
  await expect(page.getByTestId("public-menu-item").filter({ hasText: "Teh Tarik" }).first()).toContainText("RM");
  await expect(page.getByTestId("public-menu-status")).toBeVisible();
  expect((await page.request.get("/m/no-such-shop")).status()).toBe(404);
});

// Runs last: it gives the demo shop a (fake) bot token. Telegram is the fake in e2e/fake-telegram.mjs.
test("owner Telegram commands: link a chat, get the alert, update the order from Telegram", async ({ browser, request }) => {
  const FAKE_TELEGRAM = "http://localhost:3199"; // FAKE_TELEGRAM_PORT in playwright.config.ts
  const OWNER_CHAT = 9001;
  type Call = { method: string; body: { chat_id?: string | number; text?: string; reply_markup?: { inline_keyboard: { text: string; callback_data: string }[][] } } };
  const sentToOwner = async () =>
    ((await (await request.get(`${FAKE_TELEGRAM}/calls`)).json()) as Call[]).filter(
      (c) => c.method === "sendMessage" && String(c.body.chat_id) === String(OWNER_CHAT),
    );

  const context = await browser.newContext();
  const owner = await context.newPage();
  const customer = await context.newPage();
  await login(owner);

  // A bot token is saved (connecting fails on localhost, which is fine: the token is kept).
  await owner.getByRole("link", { name: "Settings", exact: true }).click();
  await owner.locator('input[name="telegramBotToken"]').fill("123456789:AAE2eFakeTokenForPlaywrightTests0000");
  await owner.getByRole("button", { name: "Save settings" }).click();
  await expect(owner.getByText(/Settings saved/)).toBeVisible();

  const { readFileSync } = await import("node:fs");
  const db = JSON.parse(readFileSync(".data/e2e-db.json", "utf8")) as { tenants: { id: string; slug: string; telegramWebhookSecret: string }[] };
  const shop = db.tenants.find((t) => t.slug === "mamak-corner-bukit-jalil")!;
  let updateId = 1;
  const telegram = (update: Record<string, unknown>) =>
    request.post(`/api/webhook/telegram/${shop.id}`, {
      headers: { "x-telegram-bot-api-secret-token": shop.telegramWebhookSecret },
      data: { update_id: updateId++, ...update },
    });
  const say = (text: string) => telegram({ message: { chat: { id: OWNER_CHAT }, from: { id: OWNER_CHAT, first_name: "Moody" }, text } });

  // Wrong secret is refused.
  const forged = await request.post(`/api/webhook/telegram/${shop.id}`, {
    headers: { "x-telegram-bot-api-secret-token": "wrong" },
    data: { update_id: 999, message: { chat: { id: OWNER_CHAT }, text: "/owner" } },
  });
  expect(forged.status()).toBe(401);

  await request.delete(`${FAKE_TELEGRAM}/calls`);
  await owner.getByTestId("owner-alerts").getByRole("button", { name: "Get a link code" }).click();
  const command = (await owner.getByTestId("owner-link-command").textContent())!.trim();
  expect((await say(command)).ok()).toBe(true);
  await expect.poll(async () => (await sentToOwner()).map((c) => c.body.text).join("\n")).toContain("This chat will now get new-order alerts");

  // A web order reaches the owner chat with status buttons.
  await customer.goto("/demo");
  await tapButton(customer, "English");
  await tapButton(customer, /View menu/);
  await tapButton(customer, "Drinks");
  await tapButton(customer, /Iced Milo/);
  await tapButton(customer, /Checkout/);
  await tapButton(customer, /Pickup/);
  await customer.getByLabel("Message").fill("Telegram Test");
  await customer.getByLabel("Send").click();
  await customer.getByLabel("Message").fill("012-345 6789");
  await customer.getByLabel("Send").click();
  await tapButton(customer, /No note|Skip/);
  await tapButton(customer, /Confirm order/);
  await expect(bot(customer).last()).toContainText(/Order #\d+ received/);
  const orderNo = Number((await bot(customer).last().textContent())!.match(/#(\d+)/)![1]);

  let alert: Call | undefined;
  await expect.poll(async () => (alert = (await sentToOwner()).find((c) => c.body.text?.includes("New order")))).toBeTruthy();
  const preparing = alert!.body.reply_markup!.inline_keyboard.flat().find((b) => /prepar/i.test(b.text))!;
  expect(preparing).toBeTruthy();

  // Tapping the button in Telegram moves the slip on the board.
  await telegram({ callback_query: { id: "cq1", data: preparing.callback_data, from: { id: OWNER_CHAT }, message: { chat: { id: OWNER_CHAT } } } });
  await owner.getByRole("link", { name: "Orders", exact: true }).click();
  await expect(owner.locator(`[data-order-number="${orderNo}"]`).getByTestId("order-status")).toHaveText("Preparing", { timeout: 10_000 });

  // A chat that isn't linked can't press owner buttons.
  await request.delete(`${FAKE_TELEGRAM}/calls`);
  await telegram({ callback_query: { id: "cq2", data: preparing.callback_data, from: { id: 4242 }, message: { chat: { id: 4242 } } } });
  await expect
    .poll(async () => ((await (await request.get(`${FAKE_TELEGRAM}/calls`)).json()) as Call[]).find((c) => String(c.body.chat_id) === "4242")?.body.text)
    .toContain("Only the shop's linked owner chats");

  await say("/owner off");
  await expect.poll(async () => (await sentToOwner()).map((c) => c.body.text).join("\n")).toContain("Order alerts are off for this chat");
  await context.close();
});
