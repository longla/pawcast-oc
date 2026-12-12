import { createHash, timingSafeEqual } from "node:crypto";
import { buildPrompt, runAgent } from "../agent.mjs";

const LANGS = ["English", "Spanish", "Vietnamese"];
const CACHE_MS = 20 * 60 * 1000;
const cache = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Public hosting guard: every fresh run spends real Claude + Tavily credits.
const PER_IP_HOUR = Number(process.env.PAWCAST_PER_IP_HOUR || (process.env.VERCEL ? 5 : 8));
const PER_DAY = Number(process.env.PAWCAST_PER_DAY || (process.env.VERCEL ? 30 : 150));
const ipRuns = new Map();
let day = { date: "", count: 0 };
// Hosted copy needs PAWCAST_ACCESS_CODE for every live run (set PAWCAST_FREE_UNTIL to reopen it); local runs are never gated.
export const FREE_UNTIL = process.env.VERCEL ? Date.parse(process.env.PAWCAST_FREE_UNTIL || "2026-12-12T20:00:00Z") : Infinity;
// After this nobody can run live checks on the hosted copy, code or not (4:00 PM PT Dec 12, 2026; override with PAWCAST_CLOSES_AT).
export const CLOSES_AT = process.env.VERCEL ? Date.parse(process.env.PAWCAST_CLOSES_AT || "2026-12-13T00:00:00Z") : Infinity;
const MAX_BAD_CODES = 10;
const badCodes = new Map();
const digest = (s) => createHash("sha256").update(String(s)).digest();

export function codeRequired() {
  return Date.now() >= FREE_UNTIL;
}

function checkCode(req, code) {
  if (Date.now() >= CLOSES_AT) return "ended";
  if (!codeRequired()) return null;
  const real = process.env.PAWCAST_ACCESS_CODE;
  if (!real) return "ended";
  const ip = clientIp(req), now = Date.now();
  const bad = (badCodes.get(ip) || []).filter((t) => now - t < 3600_000);
  if (bad.length >= MAX_BAD_CODES) return "tooMany";
  if (code && timingSafeEqual(digest(code.trim()), digest(real.trim()))) return null;
  if (code) badCodes.set(ip, [...bad, now]);
  return code ? "wrong" : "need";
}

const clientIp = (req) => (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || req.socket?.remoteAddress || "?";
function overLimit(req) {
  const ip = clientIp(req);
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
  // Vercel pre-parses JSON bodies; the local server hands us the raw stream.
  if (req.body !== undefined) return typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 200_000) throw new Error("body too large");
  }
  return JSON.parse(raw || "{}");
}

export async function handleRun(req, res) {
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
  const locked = checkCode(req, typeof body.code === "string" ? body.code : "");
  if (locked) {
    send({ type: "locked", reason: locked });
    return res.end();
  }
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
