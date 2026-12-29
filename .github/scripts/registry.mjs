import { setTimeout as sleep } from "node:timers/promises";

export const REGISTRY = "https://registry.npmjs.org/";

const ATTEMPTS = 4;

export async function fetch_json(url, options = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(60_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      if (attempt === ATTEMPTS) throw new Error(`${url}: ${error.message}`);
      await sleep(attempt * 2_000);
    }
  }
}

export function post_json(url, body) {
  return fetch_json(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function package_url(name, version = "") {
  return `${REGISTRY}${name.replace("/", "%2F")}${version && `/${version}`}`;
}

export async function map_limit(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}
