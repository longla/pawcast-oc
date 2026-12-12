import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { handleRun } from "./lib/run.mjs";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const PORT = Number(process.env.PORT || 4317);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png" };
const VENDOR = {
  "/vendor/marked.js": "node_modules/marked/lib/marked.umd.js",
  "/vendor/purify.js": "node_modules/dompurify/dist/purify.min.js",
};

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
