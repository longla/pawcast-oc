import { CLOSES_AT, FREE_UNTIL, codeRequired } from "../lib/run.mjs";

export default function handler(req, res) {
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({
    anthropic: !!process.env.ANTHROPIC_API_KEY,
    tavily: !!process.env.TAVILY_API_KEY,
    freeUntil: new Date(FREE_UNTIL).toISOString(),
    codeRequired: codeRequired(),
    closesAt: new Date(CLOSES_AT).toISOString(),
    open: Date.now() < CLOSES_AT,
  }));
}
