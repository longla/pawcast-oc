import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { buildPrompt, runAgent } from "./agent.mjs";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const PORT = Number(process.env.PORT || 4317);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
const VENDOR = {
  "/vendor/marked.js": "node_modules/marked/lib/marked.umd.js",
  "/vendor/purify.js": "node_modules/dompurify/dist/purify.min.js",
};

const LANGS = ["English", "Spanish", "Vietnamese"];
const CACHE_MS = 20 * 60 * 1000;
const cache = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Public hosting guard: every fresh run spends real Claude + Tavily credits.
const PER_IP_HOUR = Number(process.env.PAWCAST_PER_IP_HOUR || 8);
const PER_DAY = Number(process.env.PAWCAST_PER_DAY || 150);
const ipRuns = new Map();
let day = { date: "", count: 0 };
function overLimit(req) {
  const ip = req.headers["fly-client-ip"] || req.socket.remoteAddress || "?";
  const now = Date.now(), today = new Date().toISOString().slice(0, 10);
  if (day.date !== today) day = { date: today, count: 0 };
  const recent = (ipRuns.get(ip) || []).filter((t) => now - t < 3600_000);
  if (recent.length >= PER_IP_HOUR) return "You've hit the hourly limit for live checks. Please try again in a little while.";
  if (day.count >= PER_DAY) return "Pawcast has hit today's limit for live checks. Please try again tomorrow.";
  recent.push(now);
  ipRuns.set(ip, recent);
  day.count++;
  return null;
}

async function readBody(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 200_000) throw new Error("body too large");
  }
  return JSON.parse(raw || "{}");
}

async function handleRun(req, res) {
  const body = await readBody(req);
  const mode = ["report", "lost", "ask"].includes(body.mode) ? body.mode : "ask";
  const prior = Array.isArray(body.history)
    ? body.history.filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string").slice(-8)
    : [];
  const lang = LANGS.includes(body.lang) ? body.lang : "English";
  const history = [...prior, { role: "user", content: buildPrompt(mode, body.fields || {}, lang) }];

  res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
  const ac = new AbortController();
  res.on("close", () => ac.abort());
  const send = (ev) => res.write(`data: ${JSON.stringify(ev)}\n\n`);
  send({ type: "prompt", text: history.at(-1).content });

  // Lost-pet runs are personal and chats depend on history, so only stateless lookups are shared.
  const key = mode !== "lost" && prior.length === 0 ? JSON.stringify([mode, lang, body.fields || {}]) : null;
  const hit = key && cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) {
    for (const ev of hit.events) {
      if (ac.signal.aborted) break;
      send(ev.type === "done" ? { ...ev, cachedMin: Math.round((Date.now() - hit.at) / 60000) } : ev);
      if (ev.type === "tool_start" || ev.type === "tool_done") await sleep(70);
      else if (ev.type === "text") await sleep(4);
    }
    return res.end();
  }

  const limited = overLimit(req);
  if (limited) {
    send({ type: "error", text: limited });
    return res.end();
  }

  const events = [];
  const emit = (ev) => {
    events.push(ev);
    send(ev);
  };
  try {
    await runAgent({ mode, history, emit, signal: ac.signal });
    if (key && events.some((e) => e.type === "done")) cache.set(key, { at: Date.now(), events });
  } catch (err) {
    if (!ac.signal.aborted) {
      console.error(err);
      emit({ type: "error", text: err?.message || String(err) });
    }
  }
  res.end();
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (req.method === "POST" && url.pathname === "/api/run") return await handleRun(req, res);
    if (url.pathname === "/api/health") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ anthropic: !!process.env.ANTHROPIC_API_KEY, tavily: !!process.env.TAVILY_API_KEY }));
    }
    const rel = VENDOR[url.pathname] || join("public", normalize(url.pathname === "/" ? "/index.html" : url.pathname));
    if (!rel.startsWith("public") && !VENDOR[url.pathname]) throw Object.assign(new Error("nope"), { code: "ENOENT" });
    const data = await readFile(join(ROOT, rel));
    res.writeHead(200, { "content-type": TYPES[extname(rel)] || "application/octet-stream" });
    res.end(data);
  } catch (err) {
    if (!res.headersSent) res.writeHead(err.code === "ENOENT" ? 404 : 500);
    res.end();
  }
});

server.listen(PORT, () => console.log(`Pawcast OC on http://localhost:${PORT}`));
