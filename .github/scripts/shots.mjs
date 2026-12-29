import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, devices } from "@playwright/test";
import { clean, detail, record, table } from "./record.mjs";

const OUT_DIR = join(process.env.RUNNER_TEMP, "shots");
const ALLOWED_HOSTS = [
  "honeycomb.bard-dev.com",
  "honeycomb-demos.vercel.app",
  "honeycomb-demo-react-next.vercel.app",
];
const PREVIEW_HOST = /^[a-z0-9-]+-kkocots-projects\.vercel\.app$/;
const LIST_LIMIT = 15;

const SIZES = [
  [
    "1440x900",
    { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
  ],
  ["390x844", { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } }],
];
const ASSET_TYPES = {
  script: /javascript|ecmascript/i,
  stylesheet: /text\/css/i,
};

function is_allowed(raw) {
  if (!URL.canParse(raw)) return false;
  const { protocol, hostname, port, username, password } = new URL(raw);
  if (protocol !== "https:" || port || username || password) return false;
  return ALLOWED_HOSTS.includes(hostname) || PREVIEW_HOST.test(hostname);
}

function read_urls() {
  const urls = (process.env.IN_SMOKE_URLS ?? "")
    .split(/[\s,]+/)
    .filter(Boolean);
  if (urls.length === 0) throw new Error("smoke_urls: pusta lista");
  const rejected = urls.filter((url) => !is_allowed(url));
  if (rejected.length > 0)
    throw new Error(`smoke_urls: niedozwolone adresy ${rejected.join(" ")}`);
  return [...new Set(urls)];
}

function watch_page(page) {
  const seen = {
    page_errors: [],
    console_errors: [],
    failed_requests: [],
    bad_assets: [],
    assets: 0,
  };
  page.on("console", (message) => {
    if (message.type() === "error") seen.console_errors.push(message.text());
  });
  page.on("pageerror", (error) => seen.page_errors.push(error.message));
  page.on("requestfailed", (request) => {
    const reason = request.failure()?.errorText ?? "nieznany blad";
    const entry = `${request.method()} ${request.url()} ${reason}`;
    const is_asset = request.resourceType() in ASSET_TYPES;
    // Nawigacja przerywa trwajace pobrania, wiec ERR_ABORTED nie swiadczy o zepsutym pliku.
    if (is_asset && reason !== "net::ERR_ABORTED") seen.bad_assets.push(entry);
    else seen.failed_requests.push(entry);
  });
  page.on("response", (response) => {
    const url = response.url();
    const status = response.status();
    if (status >= 400)
      seen.failed_requests.push(
        `${response.request().method()} ${url} HTTP ${status}`,
      );
    const expected = ASSET_TYPES[response.request().resourceType()];
    if (!expected || !url.startsWith("http") || (status >= 300 && status < 400))
      return;
    seen.assets += 1;
    const type = response.headers()["content-type"] ?? "brak";
    if (status >= 400 || !expected.test(type))
      seen.bad_assets.push(`${url} HTTP ${status} ${type}`);
  });
  return seen;
}

async function visit(browser, { url, size, device, file }) {
  const context = await browser.newContext({
    ...device,
    deviceScaleFactor: 1,
    locale: "en-US",
  });
  const page = await context.newPage();
  const seen = watch_page(page);
  const result = {
    url,
    size,
    status: 0,
    final_url: "",
    text_length: 0,
    seen,
    problems: [],
  };
  try {
    const response = await page.goto(url, { timeout: 45_000 });
    await page
      .waitForLoadState("networkidle", { timeout: 10_000 })
      .catch(() => null);
    result.status = response?.status() ?? 0;
    result.final_url = page.url();
    result.text_length = await page.evaluate(
      () => document.body.innerText.trim().length,
    );
    await page.screenshot({
      path: join(OUT_DIR, file),
      fullPage: true,
      animations: "disabled",
    });
    if (result.status !== 200) result.problems.push(`HTTP ${result.status}`);
    if (!is_allowed(result.final_url))
      result.problems.push(`przekierowanie na ${result.final_url}`);
    if (result.text_length === 0) result.problems.push("pusta strona");
    if (seen.bad_assets.length > 0)
      result.problems.push(`zle JS/CSS: ${seen.bad_assets.length}`);
    if (seen.page_errors.length > 0)
      result.problems.push(`wyjatki JS: ${seen.page_errors.length}`);
  } catch (error) {
    result.problems.push(error.message.split("\n")[0]);
  } finally {
    await context.close();
  }
  return result;
}

function report_visit({ url, size, problems, seen }) {
  const { console_errors, failed_requests } = seen;
  const quiet = console_errors.length === 0 && failed_requests.length === 0;
  const counts = `bledy konsoli ${console_errors.length}, nieudane zadania ${failed_requests.length}`;
  record({
    check: `smoke ${size}`,
    target: url,
    status: problems.length > 0 ? "FAIL" : quiet ? "PASS" : "UWAGA",
    note: [...problems, counts].join("; "),
  });

  const groups = {
    "Wyjatki JS": seen.page_errors,
    Konsola: console_errors,
    "Nieudane zadania": failed_requests,
    "JS/CSS": seen.bad_assets,
  };
  for (const [name, entries] of Object.entries(groups)) {
    if (entries.length === 0) continue;
    const lines = [...new Set(entries)].slice(0, LIST_LIMIT);
    detail(`\n#### ${name}: ${url} ${size}\n`);
    detail(lines.map((line) => `- ${clean(line).slice(0, 300)}`).join("\n"));
  }
}

async function main() {
  const urls = read_urls();
  mkdirSync(OUT_DIR, { recursive: true });
  const browser = await chromium.launch();
  const results = [];
  try {
    for (const [index, url] of urls.entries()) {
      const { hostname, pathname } = new URL(url);
      const slug = `${hostname}${pathname}`
        .replace(/[^a-z0-9]+/gi, "-")
        .replace(/-$/, "")
        .slice(0, 100);
      for (const [size, device] of SIZES) {
        const file = `${String(index + 1).padStart(2, "0")}-${slug}-${size}.png`;
        const result = await visit(browser, { url, size, device, file });
        results.push({ ...result, file });
        report_visit(result);
      }
    }
  } finally {
    await browser.close();
  }

  const header = [
    "Adres",
    "Rozmiar",
    "HTTP",
    "Adres koncowy",
    "Tekst body",
    "JS/CSS",
    "Zle JS/CSS",
    "Zrzut",
  ];
  const rows = results.map(
    ({ url, size, status, final_url, text_length, seen, file }) => [
      url,
      size,
      status,
      final_url === url ? "ten sam" : final_url,
      text_length,
      seen.assets,
      seen.bad_assets.length,
      file,
    ],
  );
  detail("\n### Strony\n");
  detail(table(header, rows));
}

await main().catch((error) => {
  record({ check: "smoke", status: "FAIL", note: error.message });
});
