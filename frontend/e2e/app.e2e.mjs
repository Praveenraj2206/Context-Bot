/**
 * End-to-end browser test of the full ContextBot UI.
 *
 * Prerequisites (no API keys needed):
 *   1. backend:  python -m tests.e2e_server            (port 5001, fake LLM + in-memory DB)
 *   2. frontend: VITE_API_URL=http://localhost:5001/api npm run build && npx vite preview --port 4173
 *   3. node e2e/app.e2e.mjs <path-to-a-pdf> [screenshot-dir]
 */
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import fs from "node:fs";

// Resolved via require so a globally installed Playwright works too (NODE_PATH).
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");

const BASE = process.env.E2E_URL || "http://localhost:4173";
const PDF = process.argv[2];
const SHOTS = process.argv[3] || "e2e-screenshots";
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
async function step(name, fn) {
  try {
    await fn();
    results.push(["PASS", name]);
    console.log("PASS", name);
  } catch (err) {
    results.push(["FAIL", name, err.message]);
    console.log("FAIL", name, "-", err.message.split("\n")[0]);
  }
}

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
page.setDefaultTimeout(10000);
const consoleErrors = [];
page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
page.on("pageerror", (e) => consoleErrors.push(String(e)));
const shot = (name) => page.screenshot({ path: `${SHOTS}/${name}.png` });
const email = `e2e${Date.now()}@example.com`;

await step("landing page renders", async () => {
  await page.goto(BASE);
  await page.getByRole("heading", { level: 1 }).waitFor();
  await shot("01-landing");
});

await step("guest chat works without an account", async () => {
  await page.locator("#try").scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: /Coding/ }).last().click();
  const box = page.locator("#try").getByRole("textbox", { name: "Message" });
  await box.fill("What is a closure?");
  await box.press("Enter");
  await page.locator("#try").getByText("Here is a helpful answer").waitFor();
  assert.ok(await page.getByText("4 free messages left").isVisible());
  await page.locator("#try").screenshot({ path: `${SHOTS}/02-guest.png` });
});

await step("register validates and creates account", async () => {
  await page.goto(`${BASE}/register`);
  await page.getByLabel("Name", { exact: true }).fill("Asha");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill("secret123");
  await shot("03-register");
  await page.getByRole("button", { name: /Create account/ }).click();
  await page.getByText("Account created").waitFor();
});

await step("login wrong password shows error", async () => {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill("wrongpass");
  await page.getByRole("button", { name: /Sign in/ }).click();
  await page.getByText("Invalid credentials").waitFor();
});

await step("login succeeds and opens chat", async () => {
  await page.getByLabel("Password", { exact: true }).fill("secret123");
  await page.getByRole("button", { name: /Sign in/ }).click();
  await page.getByText("What's on your mind?").waitFor();
  await shot("04-chat-empty");
});

await step("theme selection + streaming + step format", async () => {
  await page.getByRole("radio", { name: /Coding/ }).click();
  await page.getByText("Ship something great today.").waitFor();
  await page.getByLabel(/Response format/).click();
  await page.getByRole("option", { name: /Step-by-step/ }).click();
  const box = page.getByRole("textbox", { name: "Message" });
  await box.fill("Explain Python decorators. My name is Asha and I'm learning Rust");
  await box.press("Enter");
  // streaming: cursor visible while text grows
  await page.locator(".cursor-blink").waitFor({ timeout: 5000 });
  await shot("05-streaming");
  await page.locator(".cursor-blink").waitFor({ state: "detached", timeout: 15000 });
  assert.match(page.url(), /\/chat\/[a-f0-9]{24}$/);
  await page.getByText("context locked").waitFor();
});

await step("AI title appears in sidebar", async () => {
  await page.getByRole("button", { name: /Python Decorators Explained/ }).first().waitFor({ timeout: 8000 });
});

await step("memory toast after personal info", async () => {
  await page.getByText(/Saved \d new memor/).waitFor({ timeout: 8000 });
  await shot("06-chat-reply");
});

await step("second message continues conversation", async () => {
  const box = page.getByRole("textbox", { name: "Message" });
  await box.fill("Show an example with functools.wraps");
  await box.press("Enter");
  await page.waitForFunction(() => document.querySelectorAll(".prose-chat").length === 2 &&
    !document.querySelector(".cursor-blink") && !document.querySelector('[aria-label="Assistant is typing"]'), null, { timeout: 15000 });
});

await step("summary panel generates and shows sections", async () => {
  await page.getByRole("button", { name: /Summary/ }).click();
  await page.getByRole("button", { name: /Generate summary/ }).click();
  await page.getByText("Key points").waitFor();
  await page.getByText("The user asked about Python decorators").waitFor();
  await shot("07-summary");
});

await step("insights tab generates structured insights", async () => {
  await page.getByRole("tab", { name: "Insights" }).click();
  await page.getByRole("button", { name: /Generate insights/ }).click();
  await page.getByText("Main topic").waitFor();
  await page.getByText("Learn to write decorators").waitFor();
  await shot("08-insights");
  await page.getByLabel("Close panel").click();
});

await step("history persists after reload", async () => {
  await page.reload();
  await page.getByText("Show an example with functools.wraps", { exact: true }).waitFor();
  assert.equal(await page.locator(".prose-chat").count(), 2);
});

await step("rename conversation from sidebar", async () => {
  const row = page.getByRole("button", { name: /Python Decorators Explained/ }).first();
  await row.hover();
  await page.getByLabel("Rename Python Decorators Explained").click();
  const input = page.getByLabel("Conversation title");
  await input.fill("Decorators deep dive");
  await input.press("Enter");
  await page.getByRole("button", { name: /Decorators deep dive/ }).first().waitFor();
});

await step("document upload (PDF) and listing", async () => {
  await page.getByRole("link", { name: "Documents" }).click();
  await page.getByText("No documents yet").waitFor();
  await page.locator('input[type="file"]').setInputFiles(PDF);
  await page.getByText("manual.pdf").first().waitFor({ timeout: 15000 });
  await page.getByText(/3 pages/).waitFor();
  await shot("09-documents");
});

await step("invalid file type rejected in UI", async () => {
  fs.writeFileSync(`${SHOTS}/bad.exe`, "MZ");
  await page.locator('input[type="file"]').setInputFiles(`${SHOTS}/bad.exe`);
  await page.getByText(/only PDF, DOCX and TXT/).waitFor();
});

await step("retrieval test finds the right page", async () => {
  await page.getByLabel("Search query").fill("How long is the warranty?");
  await page.getByRole("button", { name: /^Search$/ }).click();
  await page.getByText("· page 2").first().waitFor();
});

await step("RAG chat with table format and citations", async () => {
  await page.getByRole("button", { name: /^Ask$/ }).first().click();
  await page.getByText("manual.pdf").first().waitFor();
  await page.getByLabel(/Response format/).click();
  await page.getByRole("option", { name: /Table/ }).click();
  const box = page.getByRole("textbox", { name: "Message" });
  await box.fill("How long is the warranty?");
  await box.press("Enter");
  await page.getByText("Searching your documents…").waitFor();
  await page.waitForFunction(() => !document.querySelector(".cursor-blink") &&
    !document.querySelector('[aria-label="Assistant is typing"]') && document.querySelector(".prose-chat"), null, { timeout: 15000 });
  await page.getByText("Sources").waitFor();
  await page.getByText("p. 2").first().waitFor();
  await page.getByTitle("Source 1").first().click();
  await shot("10-rag-answer");
});

await step("memory page lists learned memories and supports add/delete", async () => {
  await page.getByRole("link", { name: "Memory" }).click();
  await page.getByText("User is learning Rust").waitFor();
  await page.getByLabel("Add a memory").fill("Prefers concise answers with code");
  await page.getByRole("button", { name: /^Add$/ }).click();
  await page.getByText("Prefers concise answers with code").waitFor();
  await shot("11-memory");
  const item = page.locator("li", { hasText: "Prefers concise answers with code" });
  await item.hover();
  await item.getByLabel("Delete memory").click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await page.getByText("Prefers concise answers with code").waitFor({ state: "detached" });
});

await step("profile & usage dashboard shows real counts", async () => {
  await page.getByRole("link", { name: /Profile & usage/ }).click();
  await page.getByText("Requests today").waitFor();
  await page.getByText(email).waitFor();
  const requests = await page.locator("text=Requests today").locator("xpath=..").locator("p").nth(1).textContent();
  assert.ok(Number(requests) >= 3, `requests=${requests}`);
  await page.getByText("Chat replies").waitFor();
  await shot("12-usage");
});

await step("delete conversation", async () => {
  await page.getByRole("link", { name: "Documents" }).click();
  const before = await page.getByRole("button", { name: /Delete / }).count();
  const row = page.getByRole("button", { name: /Decorators deep dive/ }).first();
  await row.hover();
  await page.getByLabel("Delete Decorators deep dive").click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await page.getByText("Conversation deleted").waitFor();
  assert.ok((await page.getByRole("button", { name: /Delete / }).count()) < before);
});

await step("mobile layout: sidebar drawer & chat", async () => {
  const mobile = await browser.newContext({ ...devices["iPhone 13"] });
  const mp = await mobile.newPage();
  mp.on("pageerror", (e) => consoleErrors.push(String(e)));
  await mp.goto(BASE);
  await mp.evaluate(([t, u]) => { localStorage.setItem("token", t); localStorage.setItem("username", u); },
    await page.evaluate(() => [localStorage.getItem("token"), localStorage.getItem("username")]));
  await mp.goto(`${BASE}/chat`);
  await mp.getByText("What's on your mind?").waitFor();
  await mp.screenshot({ path: `${SHOTS}/13-mobile-chat.png` });
  await mp.getByLabel("Open menu").click();
  await mp.getByRole("link", { name: "Documents" }).waitFor();
  await mp.screenshot({ path: `${SHOTS}/14-mobile-sidebar.png` });
  const overflow = await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  assert.equal(overflow, false, "horizontal overflow on mobile");
  await mp.goto(BASE);
  const overflowHome = await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  assert.equal(overflowHome, false, "horizontal overflow on mobile landing");
  await mp.screenshot({ path: `${SHOTS}/15-mobile-landing.png`, fullPage: false });
  await mobile.close();
});

await step("tablet layout renders", async () => {
  const tab = await browser.newContext({ viewport: { width: 820, height: 1180 } });
  const tp = await tab.newPage();
  await tp.goto(`${BASE}/login`);
  await tp.getByRole("heading", { name: "Welcome back" }).waitFor();
  const overflow = await tp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  assert.equal(overflow, false);
  await tab.close();
});

await step("logout returns to login and protects routes", async () => {
  await page.getByLabel("Log out").click();
  await page.getByRole("heading", { name: "Welcome back" }).waitFor();
  await page.goto(`${BASE}/memory`);
  await page.getByRole("heading", { name: "Welcome back" }).waitFor();
});

await step("expired token sends user to login with message", async () => {
  await page.evaluate(() => { localStorage.setItem("token", "expired.invalid.token"); localStorage.setItem("username", "x"); });
  await page.goto(`${BASE}/chat`);
  await page.getByText(/session expired/i).waitFor({ timeout: 8000 });
});

await step("no unexpected console errors", async () => {
  // 401/404 responses we deliberately triggered are logged by the browser as resource errors.
  const unexpected = consoleErrors.filter((e) => !/status of (401|404|415)/.test(e));
  assert.deepEqual(unexpected, []);
});

await browser.close();
const failed = results.filter((r) => r[0] === "FAIL");
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
