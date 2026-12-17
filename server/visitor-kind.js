// Sorts a page request into a kind of visitor, from the User-Agent header
// alone, for the admin page-view chart. Only the kind and (for crawlers)
// the crawler's published name are counted — the header itself is never
// stored, and nothing about a person is (no IP, no browser, no device).
//
// Kinds:
//   people       — a normal browser
//   google       — Google's search crawler (also renders pages for indexing)
//   bing         — Bing's search crawler (also feeds DuckDuckGo, Yahoo, Copilot)
//   ai-search    — AI tools fetching a page to answer someone, or to show it
//                  in AI search results (they can send visitors)
//   ai-training  — crawlers collecting text to train AI models
//   other-bot    — other search engines, SEO tools, link previews, scripts
//
// Names follow each crawler's own documentation (robots.txt tokens).

const RULES = [
  // ai-search before google/bing: some include "Google"/"bing" nowhere, but
  // keep the specific ones first anyway.
  ["ai-search", /OAI-SearchBot|ChatGPT-User|PerplexityBot|Perplexity-User|Claude-SearchBot|Claude-User|MistralAI-User|DuckAssistBot|YouBot/i],
  ["ai-training", /GPTBot|ClaudeBot|anthropic-ai|CCBot|Bytespider|Amazonbot|meta-externalagent|Meta-ExternalFetcher|FacebookBot|cohere-ai|cohere-training|Diffbot|Timpibot|ImagesiftBot|omgili|Applebot-Extended|AI2Bot|Ai2Bot-Dolma|PanguBot|Kangaroo Bot|Scrapy|img2dataset|SemrushBot-OCOB|webzio/i],
  ["google", /Googlebot|Google-InspectionTool|GoogleOther|Storebot-Google|AdsBot-Google|Mediapartners-Google|APIs-Google|FeedFetcher-Google|Google-Read-Aloud|Google-Site-Verification|Google-PageRenderer/i],
  ["bing", /bingbot|BingPreview|msnbot|adidxbot/i],
  ["other-bot", /bot\b|bot\/|crawl|spider|slurp|fetch|scrape|preview|facebookexternalhit|WhatsApp\/|Slackbot|Discordbot|TelegramBot|LinkedInBot|Twitterbot|Mastodon\/|Bluesky|YandexBot|Baiduspider|DuckDuckBot|Applebot|PetalBot|SeznamBot|Sogou|Qwant|ahrefs|semrush|MJ12|DotBot|DataForSeo|BLEXBot|serpstat|Barkrowler|curl\/|wget\/|python-requests|python-urllib|aiohttp|httpx|Go-http-client|okhttp|axios|node-fetch|undici|Java\/|libwww|HeadlessChrome|Lighthouse|PhantomJS|Puppeteer|Playwright|Selenium|monitor|uptime|pingdom|statuscake/i],
];

// The crawler's name as it appears in the header (e.g. "GPTBot"), short.
// The whole word around the match, so "bot/" in "SomeBot/1.0" gives "SomeBot".
function nameOf(ua, re) {
  const m = re.exec(ua);
  if (!m) return "";
  let a = m.index, b = m.index + m[0].length;
  while (a > 0 && /[\w.-]/.test(ua[a - 1])) a--;
  while (b < ua.length && /[\w.-]/.test(ua[b])) b++;
  return ua.slice(a, b).replace(/\/.*$/, "").replace(/[\s.-]+$/, "").slice(0, 40);
}

export function visitorKind(userAgent) {
  const ua = String(userAgent || "").trim();
  if (!ua) return { kind: "other-bot", name: "(no browser name)" };
  for (const [kind, re] of RULES) {
    if (re.test(ua)) return { kind, name: nameOf(ua, re) };
  }
  // Real browsers all send "Mozilla/5.0 (…)"; anything else is a tool.
  if (!/^Mozilla\/5\.0 \(/.test(ua)) return { kind: "other-bot", name: ua.split(/[\/\s;(]/)[0].slice(0, 40) || "(unknown)" };
  return { kind: "people", name: "" };
}

export const VISITOR_KINDS = ["people", "google", "bing", "ai-search", "ai-training", "other-bot"];
