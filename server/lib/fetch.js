/**
 * Fetch helper: browser-like headers, timeout, one retry per URL.
 */

export const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * @param {string} url
 * @param {{ timeoutMs?: number, retries?: number, headers?: Record<string,string> }} [options]
 * @returns {Promise<string>} response body text
 */
export async function fetchText(url, options = {}) {
  const { timeoutMs = 12000, retries = 1, headers = {} } = options;
  let lastError = null;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
        headers: {
          'user-agent': BROWSER_UA,
          accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'accept-language': 'en-US,en;q=0.9',
          'cache-control': 'no-cache',
          pragma: 'no-cache',
          ...headers,
        },
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`);
      }
      const text = await response.text();
      if (!text || text.length < 100) throw new Error('empty response body');
      return text;
    } catch (error) {
      if (error?.name === 'AbortError') {
        lastError = new Error(`timeout after ${timeoutMs}ms`);
      } else {
        lastError = error;
      }
      if (attempt < retries) await sleep(400);
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error(`fetch failed for ${url}: ${lastError?.message || String(lastError)}`);
}
