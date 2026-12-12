import { EXPIRES } from "../lib/run.mjs";

export default function handler(req, res) {
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({
    anthropic: !!process.env.ANTHROPIC_API_KEY,
    tavily: !!process.env.TAVILY_API_KEY,
    liveUntil: new Date(EXPIRES).toISOString(),
    live: Date.now() < EXPIRES,
  }));
}
