import { handleRun } from "../lib/run.mjs";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.statusCode = 405;
    return res.end();
  }
  return handleRun(req, res);
}
