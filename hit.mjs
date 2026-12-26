// Headless browser traffic for the TikTok embed page.
// Usage: node hit.mjs <videoId> [count=20] [waitMs=12000]
import { chromium } from "playwright";

const id = process.argv[2];
const count = parseInt(process.argv[3] || "20", 10);
const waitMs = parseInt(process.argv[4] || "12000", 10);
if (!id) { console.error("usage: node hit.mjs <videoId> [count] [waitMs]"); process.exit(1); }

const UAS = [
  "Mozilla/5.0 (Linux; Android 14; V2309) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
  "Mozilla/5.0 (Linux; Android 13; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
];

async function fetchProxies() {
  const urls = [
    "https://api.proxyscrape.com/v4/free-proxy-list/get?request=display_proxies&protocol=http&proxy_format=ipport&format=text&timeout=5000",
    "https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/http.txt",
  ];
  const set = new Set();
  for (const u of urls) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(15000) });
      const t = await r.text();
      for (const line of t.split(/\r?\n/)) {
        const p = line.trim();
        if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(p)) set.add(p);
      }
    } catch {}
  }
  const arr = [...set];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

async function hit(proxy, ua) {
  const launchOpts = {
    headless: true,
    args: [
      "--no-sandbox",
      "--autoplay-policy=no-user-gesture-required",
      "--disable-blink-features=AutomationControlled",
      "--mute-audio",
    ],
  };
  if (proxy) launchOpts.proxy = { server: "http://" + proxy };
  let browser;
  try {
    browser = await chromium.launch(launchOpts);
    const ctx = await browser.newContext({
      userAgent: ua,
      viewport: { width: 412, height: 915 },
      locale: "en-US",
      isMobile: ua.includes("Mobile"),
      hasTouch: ua.includes("Mobile"),
    });
    const page = await ctx.newPage();
    await page.goto(`https://ishanxczsx2023.github.io/tt-embed/?id=${id}`, {
      waitUntil: "domcontentloaded",
      timeout: 25000,
    });
    await page.waitForTimeout(waitMs);
    const title = await page.title();
    const hasIframe = await page.$("iframe") !== null;
    await browser.close();
    return { ok: hasIframe, title, proxy: proxy || "direct" };
  } catch (e) {
    try { if (browser) await browser.close(); } catch {}
    return { ok: false, error: String(e.message || e).slice(0, 80), proxy: proxy || "direct" };
  }
}

async function main() {
  console.log(`Hit target id=${id} count=${count} wait=${waitMs}ms from US runner`);
  const proxies = await fetchProxies();
  console.log(`Fetched ${proxies.length} proxies`);
  const candidates = proxies.slice(0, Math.max(count * 2, count + 5));
  const tasks = candidates.map((p, i) => () => hit(p, UAS[i % UAS.length]));
  let ok = 0, done = 0;
  const workers = Math.min(6, tasks.length);
  let next = 0;
  async function worker() {
    while (next < tasks.length) {
      const idx = next++;
      const r = await tasks[idx]();
      done++;
      if (r.ok) { ok++; console.log(`[hit ${done}/${tasks.length}] OK ${r.proxy}`); }
      else console.log(`[hit ${done}/${tasks.length}] fail ${r.proxy} ${r.error || ""}`);
    }
  }
  await Promise.all(Array.from({ length: workers }, worker));
  console.log(`SUMMARY: ${ok} ok / ${done} attempts`);
}

main().catch((e) => { console.error(e); process.exit(1); });
