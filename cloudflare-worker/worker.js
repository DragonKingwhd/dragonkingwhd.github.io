const ALLOWED_ORIGINS = new Set([
  "https://dragonkingai.com",
  "https://www.dragonkingai.com",
]);

const COUNTRY_CENTROIDS = {
  CN: [35.86, 104.19], US: [37.09, -95.71], JP: [36.2, 138.25],
  GB: [55.37, -3.43], DE: [51.16, 10.45], FR: [46.22, 2.21],
  CA: [56.13, -106.34], AU: [-25.27, 133.77], SG: [1.35, 103.82],
  KR: [35.9, 127.76], HK: [22.31, 114.16], TW: [23.69, 120.96],
  IN: [20.59, 78.96], RU: [61.52, 105.31], BR: [-14.23, -51.92],
  NL: [52.13, 5.29], SE: [60.12, 18.64], CH: [46.81, 8.22],
  AE: [23.42, 53.85],
};

const CITY_CENTROIDS = {
  "Tokyo": [35.68, 139.77],
  "Osaka": [34.69, 135.50],
  "Hong Kong": [22.32, 114.17],
  "Taipei": [25.03, 121.57],
  "Kaohsiung": [22.63, 120.30],
  "Singapore": [1.35, 103.82],
  "Seoul": [37.57, 126.98],
  "Beijing": [39.90, 116.41],
  "Shanghai": [31.23, 121.47],
  "Shenzhen": [22.54, 114.06],
  "Guangzhou": [23.13, 113.26],
  "Hangzhou": [30.27, 120.15],
  "Los Angeles": [34.05, -118.24],
  "San Jose": [37.34, -121.89],
  "San Francisco": [37.77, -122.42],
  "New York": [40.71, -74.01],
  "Seattle": [47.61, -122.33],
  "Ashburn": [39.04, -77.49],
  "Reston": [38.96, -77.36],
  "Floris": [38.94, -77.41],
  "Dubai": [25.20, 55.27],
  "Frankfurt am Main": [50.11, 8.68],
  "Paris": [48.86, 2.35],
  "London": [51.51, -0.13],
};

const ALLOWED_RSS_HOSTS = new Set([
  "www.science.org",
  "www.nature.com",
  "journals.sagepub.com",
  "ieeexplore.ieee.org",
  "rss.arxiv.org",
  "export.arxiv.org",
  "api.openreview.net",
  "api.openalex.org",
  "huggingface.co",
]);

const BLOCKED_UA_RE =
  /curl|wget|python|httpx|aiohttp|scrapy|go-http-client|node-fetch|axios|postman|insomnia|headless|playwright|puppeteer/i;

const MAX_QUESTION_CHARS = 800;
const MAX_CONTEXT_CHARS = 3500;
const MAX_HISTORY_ITEMS = 4;
const MAX_HISTORY_ITEM_CHARS = 800;

const RATE_LIMIT_PER_MIN = 5;
const RATE_LIMIT_PER_DAY = 20;
const GLOBAL_DAILY_CAP = 200;

function corsHeaders(origin) {
  if (!origin || !ALLOWED_ORIGINS.has(origin)) {
    return { Vary: "Origin" };
  }
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Blog-Client",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function jsonResponse(payload, status, origin) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders(origin),
    },
  });
}

function timingSafeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") {
    return false;
  }
  const encoder = new TextEncoder();
  const bufA = encoder.encode(a);
  const bufB = encoder.encode(b);
  const maxLen = Math.max(bufA.length, bufB.length);
  let diff = bufA.length ^ bufB.length;
  for (let i = 0; i < maxLen; i++) {
    const byteA = i < bufA.length ? bufA[i] : 0;
    const byteB = i < bufB.length ? bufB[i] : 0;
    diff |= byteA ^ byteB;
  }
  return diff === 0;
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatBeijingTime(date) {
  const bj = new Date(date.getTime() + 8 * 60 * 60 * 1000);
  return `${bj.toISOString().slice(0, 19).replace("T", " ")} (北京时间)`;
}

async function sendResendEmail(env, subject, html) {
  if (!env.RESEND_API_KEY) {
    return;
  }
  const toEmail = env.NOTIFY_EMAIL || "dragonkingwhd@gmail.com";
  try {
    await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
      },
      body: JSON.stringify({
        from: "Dragonking Blog <onboarding@resend.dev>",
        to: [toEmail],
        subject,
        html,
      }),
    });
  } catch {
    // Never fail user-facing requests if email delivery encounters an error.
  }
}

function validateWebClient(request) {
  const origin = request.headers.get("Origin");
  if (!origin || !ALLOWED_ORIGINS.has(origin)) {
    return { ok: false, response: jsonResponse({ error: "Forbidden origin" }, 403, origin) };
  }

  const ua = request.headers.get("User-Agent") || "";
  if (!ua || BLOCKED_UA_RE.test(ua)) {
    return { ok: false, response: jsonResponse({ error: "Forbidden client" }, 403, origin) };
  }

  const blogClient = request.headers.get("X-Blog-Client");
  if (blogClient !== "dragonkingai-web") {
    return {
      ok: false,
      response: jsonResponse({ error: "Missing or invalid client header" }, 403, origin),
    };
  }

  return { ok: true, origin };
}

async function handleChat(request, env, ctx) {
  const clientCheck = validateWebClient(request);
  if (!clientCheck.ok) {
    return clientCheck.response;
  }
  const { origin } = clientCheck;

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400, origin);
  }

  if (!body || typeof body !== "object") {
    return jsonResponse({ error: "Invalid request payload" }, 400, origin);
  }

  const question = typeof body.question === "string" ? body.question.trim() : "";
  if (!question) {
    return jsonResponse({ error: "问题不能为空" }, 400, origin);
  }
  if (question.length > MAX_QUESTION_CHARS) {
    return jsonResponse(
      { error: `问题长度不能超过 ${MAX_QUESTION_CHARS} 字` },
      400,
      origin
    );
  }

  const rawContext = typeof body.context === "string" ? body.context : "";
  if (rawContext.length > MAX_CONTEXT_CHARS) {
    return jsonResponse(
      { error: `上下文长度不能超过 ${MAX_CONTEXT_CHARS} 字` },
      400,
      origin
    );
  }
  const context = rawContext.trim();

  const sanitizedHistory = [];
  if (body.history !== undefined) {
    if (!Array.isArray(body.history)) {
      return jsonResponse({ error: "Invalid history format" }, 400, origin);
    }
    if (body.history.length > MAX_HISTORY_ITEMS) {
      return jsonResponse(
        { error: `历史对话最多保留 ${MAX_HISTORY_ITEMS} 条` },
        400,
        origin
      );
    }
    for (const item of body.history) {
      if (
        !item ||
        typeof item !== "object" ||
        (item.role !== "user" && item.role !== "assistant") ||
        typeof item.content !== "string"
      ) {
        return jsonResponse({ error: "Invalid history entry" }, 400, origin);
      }
      const content = item.content.trim();
      if (content.length > MAX_HISTORY_ITEM_CHARS) {
        return jsonResponse(
          { error: `单条历史消息不能超过 ${MAX_HISTORY_ITEM_CHARS} 字` },
          400,
          origin
        );
      }
      if (content) {
        sanitizedHistory.push({ role: item.role, content });
      }
    }
  }

  const pageUrl =
    typeof body.page_url === "string" ? body.page_url.trim().slice(0, 500) : "";
  const pageTitle =
    typeof body.page_title === "string" ? body.page_title.trim().slice(0, 300) : "";

  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const now = new Date();
  const nowIso = now.toISOString();
  const oneMinAgoIso = new Date(now.getTime() - 60 * 1000).toISOString();
  const dayStartIso = `${nowIso.slice(0, 10)}T00:00:00.000Z`;

  const globalDailyRow = await env.DB.prepare(
    "SELECT COUNT(*) AS cnt FROM chat_logs WHERE created_at >= ?"
  )
    .bind(dayStartIso)
    .first();

  if ((globalDailyRow?.cnt || 0) >= GLOBAL_DAILY_CAP) {
    return jsonResponse(
      { error: "今日全站 AI 助读额度已达上限，请明天再来。" },
      429,
      origin
    );
  }

  const ipDailyRow = await env.DB.prepare(
    "SELECT COUNT(*) AS cnt FROM chat_logs WHERE ip = ? AND created_at >= ?"
  )
    .bind(ip, dayStartIso)
    .first();

  if ((ipDailyRow?.cnt || 0) >= RATE_LIMIT_PER_DAY) {
    return jsonResponse(
      { error: `您今日的提问次数已达上限（${RATE_LIMIT_PER_DAY} 次/天），请明天再来。` },
      429,
      origin
    );
  }

  const ipMinuteRow = await env.DB.prepare(
    "SELECT COUNT(*) AS cnt FROM chat_logs WHERE ip = ? AND created_at >= ?"
  )
    .bind(ip, oneMinAgoIso)
    .first();

  if ((ipMinuteRow?.cnt || 0) >= RATE_LIMIT_PER_MIN) {
    return jsonResponse(
      { error: "提问过于频繁，请 1 分钟后再试。" },
      429,
      origin
    );
  }

  if (!env.DEEPSEEK_API_KEY) {
    return jsonResponse({ error: "AI service is not configured" }, 500, origin);
  }

  const systemPromptParts = [
    "你是 Dragonking 个人技术博客（dragonkingai.com）的 AI 助读助手。",
    "请基于当前页面内容，用清晰、准确、简洁的中文回答读者的问题；如果问题超出页面内容，可以结合通用技术知识补充，并明确说明哪些是文章原文内容、哪些是延伸解释。",
  ];
  if (pageTitle || pageUrl) {
    systemPromptParts.push(`当前页面：${pageTitle || "未命名页面"} (${pageUrl || "/"})`);
  }
  if (context) {
    systemPromptParts.push(`页面正文摘录：\n${context}`);
  }

  const messages = [
    { role: "system", content: systemPromptParts.join("\n\n") },
    ...sanitizedHistory,
    { role: "user", content: question },
  ];

  let deepseekResp;
  try {
    deepseekResp = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.DEEPSEEK_API_KEY}`,
      },
      body: JSON.stringify({
        model: "deepseek-chat",
        messages,
        max_tokens: 1000,
        temperature: 0.7,
      }),
    });
  } catch {
    return jsonResponse({ error: "无法连接 DeepSeek 服务，请稍后重试" }, 502, origin);
  }

  if (!deepseekResp.ok) {
    return jsonResponse(
      { error: `DeepSeek 服务返回异常（${deepseekResp.status}）` },
      502,
      origin
    );
  }

  const deepseekData = await deepseekResp.json();
  const answer = deepseekData?.choices?.[0]?.message?.content?.trim() || "";
  if (!answer) {
    return jsonResponse({ error: "AI 未返回有效内容，请稍后重试" }, 502, origin);
  }

  const country = request.cf?.country || "";
  await env.DB.prepare(
    `INSERT INTO chat_logs (ip, country, page_url, page_title, question, answer, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(ip, country, pageUrl, pageTitle, question, answer, nowIso)
    .run();

  const chatSubject = `[AI 助读提问] ${pageTitle || pageUrl || "Dragonking Blog"}`;
  const chatHtml = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; line-height: 1.6; color: #1f2328;">
      <h3 style="margin: 0 0 12px;">有读者在 AI 助读发起了新提问</h3>
      <p style="margin: 4px 0;"><strong>页面：</strong>${escapeHtml(pageTitle || "未命名页面")} (<code>${escapeHtml(pageUrl || "/")}</code>)</p>
      <p style="margin: 4px 0;"><strong>访客：</strong>${escapeHtml(ip)}${country ? ` · ${escapeHtml(country)}` : ""}</p>
      <p style="margin: 4px 0;"><strong>时间：</strong>${escapeHtml(formatBeijingTime(now))}</p>
      <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 12px 0;" />
      <p style="margin: 6px 0;"><strong>问题：</strong></p>
      <pre style="white-space: pre-wrap; background: #f6f8fa; padding: 10px 12px; border-radius: 6px;">${escapeHtml(question)}</pre>
      <p style="margin: 10px 0 6px;"><strong>AI 回答：</strong></p>
      <pre style="white-space: pre-wrap; background: #f6f8fa; padding: 10px 12px; border-radius: 6px;">${escapeHtml(answer)}</pre>
    </div>
  `;
  ctx.waitUntil(sendResendEmail(env, chatSubject, chatHtml));

  return jsonResponse({ answer }, 200, origin);
}

async function handleVisit(request, env, ctx) {
  const clientCheck = validateWebClient(request);
  if (!clientCheck.ok) {
    return clientCheck.response;
  }
  const { origin } = clientCheck;

  let body = {};
  try {
    const parsed = await request.json();
    if (parsed && typeof parsed === "object") {
      body = parsed;
    }
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400, origin);
  }

  const pageUrl =
    typeof body.page_url === "string" ? body.page_url.trim().slice(0, 500) : "";
  const pageTitle =
    typeof body.page_title === "string" ? body.page_title.trim().slice(0, 300) : "";

  if (pageUrl.startsWith("/admin") || pageUrl.startsWith("/ai-logs")) {
    return jsonResponse({ ok: true, notified: false }, 200, origin);
  }

  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const country = request.cf?.country || "";
  const city = request.cf?.city || "";
  const rawLat = Number.parseFloat(request.cf?.latitude);
  const rawLng = Number.parseFloat(request.cf?.longitude);
  const lat = Number.isFinite(rawLat) ? rawLat : null;
  const lng = Number.isFinite(rawLng) ? rawLng : null;
  const now = new Date();
  const nowIso = now.toISOString();
  const oneDayAgoIso = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();

  const recentNotified = await env.DB.prepare(
    "SELECT id FROM visit_logs WHERE ip = ? AND notified = 1 AND created_at >= ? LIMIT 1"
  )
    .bind(ip, oneDayAgoIso)
    .first();

  const notified = recentNotified ? 0 : 1;

  await env.DB.prepare(
    `INSERT INTO visit_logs (ip, country, city, lat, lng, page_url, page_title, notified, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(ip, country, city, lat, lng, pageUrl, pageTitle, notified, nowIso)
    .run();

  if (notified === 1) {
    const locationText = [country, city].filter(Boolean).join(" / ") || "未知地区";
    const visitSubject = `[新访客] ${pageTitle || pageUrl || "dragonkingai.com"} (${locationText})`;
    const visitHtml = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; line-height: 1.6; color: #1f2328;">
        <h3 style="margin: 0 0 12px;">博客有新访客到达</h3>
        <p style="margin: 4px 0;"><strong>页面标题：</strong>${escapeHtml(pageTitle || "未命名页面")}</p>
        <p style="margin: 4px 0;"><strong>访问路径：</strong><code>${escapeHtml(pageUrl || "/")}</code></p>
        <p style="margin: 4px 0;"><strong>访客 IP：</strong>${escapeHtml(ip)}</p>
        <p style="margin: 4px 0;"><strong>地区：</strong>${escapeHtml(locationText)}</p>
        <p style="margin: 4px 0;"><strong>时间：</strong>${escapeHtml(formatBeijingTime(now))}</p>
      </div>
    `;
    ctx.waitUntil(sendResendEmail(env, visitSubject, visitHtml));
  }

  return jsonResponse({ ok: true, notified: notified === 1 }, 200, origin);
}

async function handleVisitors(request, env) {
  const origin = request.headers.get("Origin");
  if (origin && !ALLOWED_ORIGINS.has(origin)) {
    return jsonResponse({ error: "Forbidden origin" }, 403, origin);
  }

  try {
    const { results } = await env.DB.prepare(
      `SELECT
         country,
         city,
         ROUND(AVG(lat), 2) AS lat,
         ROUND(AVG(lng), 2) AS lng,
         COUNT(DISTINCT ip) AS visitors,
         COUNT(*) AS visits,
         MAX(created_at) AS last_seen
       FROM visit_logs
       WHERE country != ''
       GROUP BY country, city
       ORDER BY visits DESC
       LIMIT 300`
    ).all();

    const points = [];
    let totalVisits = 0;
    const countries = new Set();

    for (const row of results || []) {
      totalVisits += Number(row.visits || 0);
      if (row.country) countries.add(row.country);

      const hasCoords = row.lat !== null && row.lat !== undefined && row.lng !== null && row.lng !== undefined;
      let pLat = hasCoords ? Number(row.lat) : NaN;
      let pLng = hasCoords ? Number(row.lng) : NaN;
      if (!Number.isFinite(pLat) || !Number.isFinite(pLng)) {
        const fallback = CITY_CENTROIDS[row.city] || COUNTRY_CENTROIDS[row.country];
        if (!fallback) continue;
        [pLat, pLng] = fallback;
      }

      points.push({
        country: row.country,
        city: row.city || row.country,
        lat: pLat,
        lng: pLng,
        visitors: Number(row.visitors || 1),
        visits: Number(row.visits || 1),
        last_seen: row.last_seen,
      });
    }

    return new Response(
      JSON.stringify({
        total_visits: totalVisits,
        country_count: countries.size,
        points,
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=60",
          ...corsHeaders(origin || "https://dragonkingai.com"),
        },
      }
    );
  } catch {
    return jsonResponse({ error: "Failed to load visitor stats" }, 500, origin || "https://dragonkingai.com");
  }
}

async function handleLogs(request, env) {
  const origin = request.headers.get("Origin");
  if (!env.ADMIN_SECRET) {
    return jsonResponse({ error: "Admin secret is not configured" }, 500, origin);
  }

  const authHeader = request.headers.get("Authorization") || "";
  const prefix = "Bearer ";
  const token = authHeader.startsWith(prefix) ? authHeader.slice(prefix.length) : "";
  if (!token || !timingSafeEqual(token, env.ADMIN_SECRET)) {
    return jsonResponse({ error: "Unauthorized" }, 401, origin);
  }

  const url = new URL(request.url);
  const rawLimit = Number.parseInt(url.searchParams.get("limit") || "100", 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(rawLimit, 1), 200) : 100;
  const query = (url.searchParams.get("q") || "").trim();

  let stmt;
  if (query) {
    const likePattern = `%${query}%`;
    stmt = env.DB.prepare(
      `SELECT id, ip, country, page_url, page_title, question, answer, created_at
       FROM chat_logs
       WHERE question LIKE ? OR answer LIKE ? OR page_title LIKE ? OR page_url LIKE ? OR ip LIKE ?
       ORDER BY created_at DESC
       LIMIT ?`
    ).bind(likePattern, likePattern, likePattern, likePattern, likePattern, limit);
  } else {
    stmt = env.DB.prepare(
      `SELECT id, ip, country, page_url, page_title, question, answer, created_at
       FROM chat_logs
       ORDER BY created_at DESC
       LIMIT ?`
    ).bind(limit);
  }

  const { results } = await stmt.all();
  return jsonResponse({ logs: results || [] }, 200, origin);
}

function getAllowedRssOrigin(request) {
  const origin = request.headers.get("Origin");
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    return origin;
  }
  const referer = request.headers.get("Referer");
  if (referer) {
    try {
      const refOrigin = new URL(referer).origin;
      if (ALLOWED_ORIGINS.has(refOrigin)) {
        return refOrigin;
      }
    } catch {
      return null;
    }
  }
  return null;
}

async function handleRssProxy(request) {
  const effectiveOrigin = getAllowedRssOrigin(request);
  if (!effectiveOrigin) {
    return jsonResponse({ error: "Forbidden origin" }, 403, request.headers.get("Origin"));
  }

  const reqUrl = new URL(request.url);
  const rawTarget = (reqUrl.searchParams.get("url") || "").trim();
  if (!rawTarget) {
    return jsonResponse({ error: "Missing url parameter" }, 400, effectiveOrigin);
  }

  let targetUrl;
  try {
    targetUrl = new URL(rawTarget);
  } catch {
    return jsonResponse({ error: "Invalid url parameter" }, 400, effectiveOrigin);
  }

  if (targetUrl.protocol !== "https:" && targetUrl.protocol !== "http:") {
    return jsonResponse({ error: "Unsupported URL protocol" }, 400, effectiveOrigin);
  }

  if (!ALLOWED_RSS_HOSTS.has(targetUrl.hostname.toLowerCase())) {
    return jsonResponse({ error: "Forbidden upstream host" }, 403, effectiveOrigin);
  }

  let upstreamResp;
  try {
    upstreamResp = await fetch(targetUrl.toString(), {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        Accept:
          "application/rss+xml, application/atom+xml, application/xml, application/json, */*",
      },
      cf: { cacheTtl: 600, cacheEverything: true },
    });
  } catch {
    return jsonResponse({ error: "Failed to fetch upstream feed" }, 502, effectiveOrigin);
  }

  const contentType =
    upstreamResp.headers.get("Content-Type") || "application/xml; charset=utf-8";
  return new Response(upstreamResp.body, {
    status: upstreamResp.status,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=300",
      ...corsHeaders(effectiveOrigin),
    },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");

    if (request.method === "OPTIONS") {
      if (!origin || !ALLOWED_ORIGINS.has(origin)) {
        return new Response(null, { status: 403, headers: { Vary: "Origin" } });
      }
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    if (url.pathname === "/api/chat" && request.method === "POST") {
      return handleChat(request, env, ctx);
    }

    if (url.pathname === "/api/visit" && request.method === "POST") {
      return handleVisit(request, env, ctx);
    }

    if (url.pathname === "/api/visitors" && request.method === "GET") {
      return handleVisitors(request, env);
    }

    if (url.pathname === "/api/logs" && request.method === "GET") {
      return handleLogs(request, env);
    }

    if (url.pathname === "/api/rss" && request.method === "GET") {
      return handleRssProxy(request);
    }

    return jsonResponse({ error: "Not found" }, 404, origin);
  },
};
