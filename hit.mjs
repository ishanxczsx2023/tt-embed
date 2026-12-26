// Headless browser traffic for the TikTok embed page (proxy-validated).
// Usage: node hit.mjs <videoId> [count=20] [waitMs=12000]
import { chromium } from "playwright";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileP = promisify(execFile);
const id = process.argv[2];
const count = parseInt(process.argv[3] || "20", 10);
const waitMs = parseInt(process.argv[4] || "12000", 10);
if (!id) { console.error("usage: node hit.mjs <videoId> [count] [waitMs]"); process.exit(1); }
const PAGE = `https://ishanxczsx2023.github.io/tt-embed/?id=${id}`;

const UAS = [
  "Mozilla/5.0 (Linux; Android 14; V2309) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
  "Mozilla/5.0 (Linux; Android 13; SM-S911B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36",
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
];

function validIpPort(s) { return /^\d+\.\d+\.\d+\.\d+:\d+$/.test(s); }

async function fetchProxies() {
  const sources = [
    "https://api.proxyscrape.com/v4/free-proxy-list/get?request=display_proxies&protocol=http&proxy_format=ipport&format=text&timeout=5000",
    "https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/http.txt",
    "https://api.proxyscrape.com/v4/free-proxy-list/get?request=display_proxies&protocol=socks5&proxy_format=ipport&format=text&timeout=5000",
    "https://raw.githubusercontent.com/TheSpeedX/PROXY-List/master/socks5.txt",
  ];
  const out = { http: new Set(), socks: new Set() };
  for (let i = 0; i < sources.length; i++) {
    try {
      const r = await fetch(sources[i], { signal: AbortSignal.timeout(15000) });
      const t = await r.text();
      for (const line of t.split(/\r?\n/)) {
        const p = line.trim();
        if (!validIpPort(p)) continue;
        (i < 2 ? out.http : out.socks).add(p);
      }
    } catch {}
  }
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  return { http: shuffle([...out.http]), socks: shuffle([...out.socks]) };
}

async function checkProxy(proxy, scheme) {
  try {
    const { stdout } = await execFileP("curl", [
      "-s", "-o", "/dev/null", "-w", "%{http_code}", "--max-time", "7",
      "-x", `${scheme}://${proxy}`, "https://ishanxczsx2023.github.io/tt-embed/",
    ], { timeout: 9000 });
    return stdout.trim() === "200";
  } catch { return false; }
}

async function findWorking(http, socks, want) {
  const working = [];
  let i = 0, j = 0;
  const batch = async () => {
    const tasks = [];
    for (let k = 0; k < 24 && working.length < want; k++) {
      let p, scheme;
      if (i < http.length && (i <= j || j >= socks.length)) { p = http[i++]; scheme = "http"; }
      else if (j < socks.length) { p = socks[j++]; scheme = "socks5h"; }
      else if (i < http.length) { p = http[i++]; scheme = "http"; }
      else break;
      if (!p) break;
      tasks.push((async () => {
        if (await checkProxy(p, scheme)) { working.push({ proxy: p, scheme }); console.log(`[proxy OK] ${scheme}://${p}`); }
      })());
    }
    if (tasks.length) await Promise.all(tasks);
  };
  while (working.length < want && (i < http.length || j < socks.length)) await batch();
  return working;
}

async function hit(proxyInfo, ua) {
  const launchOpts = {
    headless: true,
    args: [
      "--no-sandbox", "--autoplay-policy=no-user-gesture-required",
      "--disable-blink-features=AutomationControlled", "--mute-audio",
    ],
  };
  if (proxyInfo) launchOpts.proxy = { server: `${proxyInfo.scheme === "http" ? "http" : "socks5"}://${proxyInfo.proxy}` };
  let browser;
  try {
    browser = await chromium.launch(launchOpts);
    const ctx = await browser.newContext({
      userAgent: ua, viewport: { width: 412, height: 915 }, locale: "en-US",
      isMobile: ua.includes("Mobile"), hasTouch: ua.includes("Mobile"), ignoreHTTPSErrors: true,
    });
    const page = await ctx.newPage();
    await page.goto(PAGE, { waitUntil: "domcontentloaded", timeout: 25000 });
    await page.waitForTimeout(waitMs);
    const hasIframe = await page.$("iframe") !== null;
    await browser.close();
    return { ok: hasIframe, proxy: proxyInfo ? proxyInfo.proxy : "direct" };
  } catch (e) {
    try { if (browser) await browser.close(); } catch {}
    return { ok: false, error: String(e.message || e).slice(0, 70), proxy: proxyInfo ? proxyInfo.proxy : "direct" };
  }
}

async function main() {
  console.log(`Hit target id=${id} want=${count} wait=${waitMs}ms`);
  const { http, socks } = await fetchProxies();
  console.log(`Candidates: http=${http.length} socks=${socks.length}`);
  const working = await findWorking(http, socks, Math.min(count, 40));
  console.log(`Working proxies: ${working.length}`);
  const attempts = [...working, null, null]; // plus 2 direct hits
  let ok = 0, done = 0;
  let next = 0;
  const workers = Math.min(5, attempts.length);
  async function worker() {
    while (next < attempts.length) {
      const idx = next++;
      const r = await hit(attempts[idx], UAS[idx % UAS.length]);
      done++;
      if (r.ok) { ok++; console.log(`[hit ${done}/${attempts.length}] OK ${r.proxy}`); }
      else console.log(`[hit ${done}/${attempts.length}] fail ${r.proxy} ${r.error || ""}`);
    }
  }
  await Promise.all(Array.from({ length: workers }, worker));
  console.log(`SUMMARY: ${ok} ok / ${done} attempts`);
}

main().catch((e) => { console.error(e); process.exit(1); });
