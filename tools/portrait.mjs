import { chromium } from "playwright";
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 850 } });
  p.on("pageerror", console.error);
  p.on("console", (m) => {
    if (["error", "log"].includes(m.type()))
      console.log(m.text().slice(0, 1800));
  });
  await p.goto("http://127.0.0.1:5173");
  await p.screenshot({ path: "/tmp/loading.jpg", quality: 92 });
  await p.waitForSelector("#play:enabled", { timeout: 60000 });
  for (let i = 0; i < 3; i++) {
    await p.locator("#operator button").nth(i).click();
    await p.waitForTimeout(680);
    await p.screenshot({ path: "/tmp/portrait" + i + ".jpg", quality: 95 });
  }
} finally {
  await browser.close();
}
