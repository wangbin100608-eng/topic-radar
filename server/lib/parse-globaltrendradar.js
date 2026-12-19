/**
 * globaltrendradar.com parser — regex based (no cheerio).
 *
 * This site is a SOURCE CATALOG, not a trends feed: it curates ~82 signal
 * sources (Google Trends, GitHub Trending, TikTok Creative Center, 微博热搜,
 * …) grouped into 10 region sections. The homepage structure is:
 *
 *   <h2>GLOBAL · 全球</h2> …
 *   <h3>GitHub Trending</h3>
 *   <p>开源项目、AI 框架和开发趋势。</p>
 *   <div>…<span>AI</span><span>热点</span>…</div>
 *
 * We parse region name/code from the h2 and tool name/description/tags from
 * the h3 blocks. Used in the dashboard as a data-driven candidate-source
 * directory (mode: "source-catalog") — never presented as live trend data.
 */
import { stripTags, collapseWhitespace, stripScriptsAndStyles } from './html.js';

/** Region heading → short code (e.g. "GLOBAL · 全球" → "GL"). */
const REGION_CODES = {
  GLOBAL: 'GL',
  CHINA: 'CN',
  'UNITED STATES': 'US',
  'SOUTHEAST ASIA': 'SEA',
  'AU/NZ': 'AU/NZ',
  'SOUTH AMERICA': 'SAM',
  INDIA: 'IN',
  JAPAN: 'JP',
  KOREA: 'KR',
  MENA: 'MENA',
};

function regionCodeFromTitle(title) {
  const head = String(title ?? '').split('·')[0].trim().toUpperCase();
  return REGION_CODES[head] || head || null;
}

function readHeading(html, tag) {
  const out = [];
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  let m;
  while ((m = re.exec(html))) out.push({ index: m.index, end: m.index + m[0].length, text: stripTags(m[1]) });
  return out;
}

/**
 * @param {string} html
 * @returns {{ regions: Array<{code:string|null, name:string, tools:Array<{name:string, description:string|null, tags:string[]}>}> }}
 */
export function parseGlobalTrendRadar(html) {
  const clean = stripScriptsAndStyles(String(html ?? ''));
  const h2s = readHeading(clean, 'h2');
  const regions = [];

  for (let i = 0; i < h2s.length; i += 1) {
    const name = collapseWhitespace(h2s[i].text);
    if (!name) continue;
    const sectionEnd = i + 1 < h2s.length ? h2s[i + 1].index : clean.length;
    const section = clean.slice(h2s[i].end, sectionEnd);

    const tools = [];
    const h3s = readHeading(section, 'h3');
    for (let j = 0; j < h3s.length; j += 1) {
      const toolName = collapseWhitespace(h3s[j].text);
      if (!toolName) continue;
      const blockEnd = j + 1 < h3s.length ? h3s[j + 1].index : section.length;
      const block = section.slice(h3s[j].end, blockEnd);

      let description = null;
      const pMatch = /<p\b[^>]*>([\s\S]*?)<\/p>/i.exec(block);
      if (pMatch) {
        const text = collapseWhitespace(stripTags(pMatch[1]));
        if (text) description = text;
      }

      // Tags are small spans inside the card block (e.g. AI / 热点 / 社交).
      const tags = [];
      const spanRe = /<span\b[^>]*>([\s\S]*?)<\/span>/gi;
      let s;
      while ((s = spanRe.exec(block))) {
        const tag = collapseWhitespace(stripTags(s[1]));
        if (tag && tag.length <= 12 && !tags.includes(tag)) tags.push(tag);
        if (tags.length >= 8) break;
      }

      tools.push({ name: toolName, description, tags });
    }

    regions.push({ code: regionCodeFromTitle(name), name, tools });
  }

  return { regions };
}
