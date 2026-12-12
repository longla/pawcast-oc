import { cpSync, mkdirSync } from "node:fs";

// Mirror server.mjs VENDOR: Vercel serves public/ statically, so copy the browser libs in at build time.
mkdirSync("public/vendor", { recursive: true });
cpSync("node_modules/marked/lib/marked.umd.js", "public/vendor/marked.js");
cpSync("node_modules/dompurify/dist/purify.min.js", "public/vendor/purify.js");
