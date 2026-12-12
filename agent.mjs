import Anthropic from "@anthropic-ai/sdk";
import { tavily } from "@tavily/core";

const MODEL = process.env.PAWCAST_MODEL || "claude-opus-5-5";
const MAX_ROUNDS = 6;

// Claude Code sessions export ANTHROPIC_BASE_URL for their own gateway; the app must hit the public API.
const anthropic = new Anthropic({ baseURL: process.env.PAWCAST_ANTHROPIC_BASE_URL || "https://api.anthropic.com" });
const tvly = tavily({ apiKey: process.env.TAVILY_API_KEY });

// Social and SEO-farm pages Tavily can't read well; they crowded out official sources in testing.
const NOISE = ["facebook.com", "instagram.com", "yelp.com", "m.yelp.com", "tiktok.com", "pinterest.com", "x.com", "twitter.com", "tenniswhere.com", "vacations.aircanada.com"];

const clip = (s, n) => (s && s.length > n ? s.slice(0, n) + "…" : s || "");

const TOOLS = [
  {
    name: "web_search",
    description:
      "Live web search via Tavily. Use for anything local or time-sensitive (weather, air quality, fires, beach closures, outbreaks, recalls, shelters, businesses, city rules). Call several in parallel for independent questions.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search query; include the OC city name for local questions." },
        topic: { type: "string", enum: ["general", "news"], description: "news for recent events and alerts." },
        time_range: { type: "string", enum: ["day", "week", "month", "year"], description: "Limit to recent results." },
        include_domains: { type: "array", items: { type: "string" }, description: "Restrict to these domains (e.g. official sites)." },
      },
      required: ["query"],
    },
  },
  {
    name: "read_page",
    description: "Extract the content of up to 3 specific URLs via Tavily Extract, focused on a question. Use to verify details (hours, phone numbers, fees, rules) on an official page.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {
        urls: { type: "array", items: { type: "string" }, description: "1-3 URLs." },
        question: { type: "string", description: "What you need from the pages." },
      },
      required: ["urls", "question"],
    },
  },
  {
    name: "crawl_site",
    description: "Crawl an official website via Tavily Crawl with natural-language instructions, e.g. find the lost & found / stray intake / hours pages on a shelter site.",
    eager_input_streaming: true,
    input_schema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Root URL to crawl." },
        instructions: { type: "string", description: "What pages and facts to find." },
      },
      required: ["url", "instructions"],
    },
  },
];

async function runTool(name, input) {
  if (name === "web_search") {
    if (typeof input.query !== "string" || !input.query.trim()) throw new Error("query is required");
    const res = await tvly.search(input.query, {
      searchDepth: "advanced",
      topic: input.topic === "news" ? "news" : "general",
      ...(input.time_range ? { timeRange: input.time_range } : {}),
      ...(Array.isArray(input.include_domains) && input.include_domains.length ? { includeDomains: input.include_domains } : {}),
      ...(input.include_domains?.length ? {} : { excludeDomains: NOISE }),
      maxResults: 6,
      chunksPerSource: 3,
    });
    const results = res.results.map((r) => ({ title: r.title, url: r.url, published: r.publishedDate || undefined, content: clip(r.content, 900) }));
    return { payload: { results }, sources: results.map(({ title, url }) => ({ title, url })) };
  }
  if (name === "read_page") {
    const urls = Array.isArray(input.urls) ? input.urls.filter((u) => typeof u === "string").slice(0, 3) : [];
    if (!urls.length) throw new Error("urls is required");
    const res = await tvly.extract(urls, { query: input.question, chunksPerSource: 5, extractDepth: "advanced", format: "markdown" });
    const pages = res.results.map((r) => ({ url: r.url, title: r.title, content: clip(r.rawContent, 5000) }));
    return {
      payload: { pages, failed: res.failedResults.map((f) => f.url) },
      sources: pages.map(({ title, url }) => ({ title: title || url, url })),
    };
  }
  if (name === "crawl_site") {
    if (typeof input.url !== "string") throw new Error("url is required");
    const res = await tvly.crawl(input.url, { instructions: input.instructions, maxDepth: 2, limit: 12, chunksPerSource: 3, extractDepth: "basic", format: "markdown" });
    const pages = (res.results || []).slice(0, 8).map((r) => ({ url: r.url, content: clip(r.rawContent, 1500) }));
    return { payload: { pages }, sources: pages.map(({ url }) => ({ title: url, url })) };
  }
  throw new Error(`unknown tool ${name}`);
}

const BASE_SYSTEM = `You are Pawcast, a live assistant for pet parents in Orange County, California.

You have live web tools powered by Tavily (web_search, read_page, crawl_site). Never answer local or time-sensitive facts from memory: verify them with the tools first. Run independent searches in parallel in one turn, and finish within 3 rounds of tool calls.

Prefer official and primary sources: OC Animal Care (animalcare.oc.gov, found/lost listings at petadoption.oc.gov), each city's animal services page, OC Health Care Agency beach water quality (ocbeachinfo.com), National Weather Service (weather.gov), AirNow and South Coast AQMD, CAL FIRE, OC Alert / ReadyOC, the FDA pet food recall list, local news (OC Register, LAist, Voice of OC, Patch).

Rules:
- Cite every factual claim inline as a markdown link, e.g. ([OC Animal Care](https://...)).
- Never invent phone numbers, addresses, hours, fees or dates. Give them only when a source you read shows them; otherwise say where to find them.
- If something could not be verified, say so plainly. Flag when a source is old.
- You are not a vet. For anything that sounds like an emergency, tell them to call a 24/7 emergency vet now.
- Write for a stressed, busy pet parent on a phone: short sentences, bullets, bold the action. No preamble, no closing pleasantries.`;

const MODES = {
  report: {
    effort: "medium",
    system: `MODE: Paw Report — a live safety forecast for taking a pet outside today, either for one city or for all of Orange County.

Check in parallel: today's heat and pavement risk (NWS forecasts), air quality and smoke, active wildfires, red flag warnings or evacuations, beach water quality / closures, recent wildlife alerts (coyotes, rattlesnakes), pet disease outbreaks in Southern California (e.g. canine influenza, leptospirosis, parvo), recent pet food recalls, and anything happening today that stresses pets (fireworks, big events).

Reply in exactly this shape:
VERDICT: GREEN|YELLOW|RED | <one-line headline, max 12 words>

<ONLY when the request is for all of Orange County, add exactly these 5 lines, one per region, before the sections below:
REGION: Coast | GREEN|YELLOW|RED | <max 10 words>
REGION: North OC | GREEN|YELLOW|RED | <max 10 words>
REGION: Central OC | GREEN|YELLOW|RED | <max 10 words>
REGION: South OC | GREEN|YELLOW|RED | <max 10 words>
REGION: Canyons & foothills | GREEN|YELLOW|RED | <max 10 words>
Coast = Seal Beach to San Clemente beach cities; North OC = Anaheim, Fullerton, Brea, Buena Park, Yorba Linda; Central OC = Santa Ana, Irvine, Tustin, Orange, Costa Mesa; South OC = Mission Viejo, Lake Forest, Laguna Niguel, Rancho Santa Margarita; Canyons & foothills = Silverado, Modjeska, Trabuco, Santiago Canyon and wildland edges. Regions differ: coast vs. inland temperature, wind exposure in canyons and passes, beach water by beach.>

## Right now in <city, or "Orange County">
- <emoji> **<factor>: <level>** — <one line, naming the specific place when county-wide, with citation>
(4-7 bullets, most important first)

## Best plan for today
<2-4 bullets: best walk window, where to go / avoid, what to bring>

## Watch list
<1-3 bullets on things that may change in the next few days>`,
  },
  lost: {
    effort: "medium",
    system: `MODE: Lost Pet SOS — a pet just went missing in Orange County. Speed and accuracy matter.

Do this:
1. Find which shelter takes in strays from the pet's city (OC cities differ: some use OC Animal Care, some have their own shelter or contract elsewhere). Verify on an official page; use crawl_site or read_page to find their lost & found / stray intake page, address, phone and hours.
2. Find the neighboring shelters worth checking too.
3. Find where lost/found pets in this area are posted online (shelter found-animal listings, Petco Love Lost, PawBoost, city-specific groups) — only list ones you found.

Reply in exactly this shape:
## 1. Call or visit these shelters first
<table: Shelter | Why | Phone | Address/Hours | Lost & found page>

## 2. Next 2 hours
<numbered, concrete steps tailored to the species and how it got out>

## 3. Post this now
\`\`\`post
<ready-to-paste lost pet post for Nextdoor/Facebook/Instagram, under 80 words, with the details given; use [PHONE] as the phone placeholder>
\`\`\`

## 4. Next 3 days
<bullets: shelter visit cadence, flyers, microchip registry, etc.>

## 5. Check online
<links you found>`,
  },
  ask: {
    effort: "low",
    system: `MODE: Ask — answer any question an OC pet parent has (licensing and city rules, dog beaches and parks, emergency and low-cost vets, vaccine clinics, pet-friendly places and businesses, events, adoption). Lead with the direct answer in one or two lines, then details. Keep it under 250 words unless a list is needed.`,
  },
};

const nowPT = () =>
  new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles", weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });

export function buildPrompt(mode, f = {}, lang = "English") {
  const when =
    `Current date and time in Orange County: ${nowPT()} PT.` +
    (lang === "English" ? "" : `\nWrite the entire answer in ${lang}. Keep the keywords VERDICT, REGION, GREEN, YELLOW, RED and the \`\`\`post fence exactly as written in English.`);
  if (mode === "report") {
    const area = !f.city || f.city.startsWith("All of") ? "All of Orange County, CA (county-wide, by region)" : `${f.city}, Orange County, CA`;
    return `${when}\nArea: ${area}\nPet: ${f.pet || "dog"}\nPlans today: ${f.plans || "neighborhood walks"}\n\nGive me today's Paw Report.`;
  }
  if (mode === "lost") {
    return `${when}\nMy pet is missing.\nCity: ${f.city}\nLast seen near: ${f.where || "unknown"}\nWhen: ${f.when || "just now"}\nPet: ${f.name || "(no name given)"} — ${f.species || "dog"}, ${f.breed || "unknown breed"}, ${f.color || "unknown color"}\nMicrochipped: ${f.chip || "unknown"}\nWearing: ${f.collar || "unknown"}\nTemperament / notes: ${f.notes || "none"}\n\nHelp me find my pet.`;
  }
  return `${when}\n${f.question || ""}`;
}

/** Runs the agent loop and reports progress through emit(event). */
export async function runAgent({ mode, history, emit, signal }) {
  const cfg = MODES[mode] || MODES.ask;
  const messages = history.map((m) => ({ role: m.role, content: m.content }));
  const started = Date.now();
  let toolCalls = 0;

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const stream = anthropic.beta.messages.stream(
      {
        model: MODEL,
        max_tokens: 16000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        thinking: { type: "adaptive" },
        output_config: { effort: cfg.effort },
        system: [{ type: "text", text: `${BASE_SYSTEM}\n\n${cfg.system}`, cache_control: { type: "ephemeral" } }],
        tools: TOOLS,
        messages,
      },
      { signal },
    );
    emit({ type: "status", text: round === 0 ? "Planning what to check…" : "Reading what we found…" });
    stream.on("text", (delta) => emit({ type: "text", delta }));
    const msg = await stream.finalMessage();

    if (msg.stop_reason === "refusal") {
      emit({ type: "error", text: "Claude declined this request." });
      return;
    }
    const calls = msg.content.filter((b) => b.type === "tool_use");
    if (msg.stop_reason !== "tool_use" || calls.length === 0) {
      emit({ type: "done", ms: Date.now() - started, toolCalls, model: msg.model });
      return;
    }
    if (round === MAX_ROUNDS - 1) break;

    messages.push({ role: "assistant", content: msg.content });
    const results = await Promise.all(
      calls.map(async (c) => {
        toolCalls++;
        emit({ type: "tool_start", id: c.id, name: c.name, input: c.input });
        const t0 = Date.now();
        try {
          const { payload, sources } = await runTool(c.name, c.input || {});
          emit({ type: "tool_done", id: c.id, ms: Date.now() - t0, sources });
          return { type: "tool_result", tool_use_id: c.id, content: JSON.stringify(payload) };
        } catch (err) {
          emit({ type: "tool_done", id: c.id, ms: Date.now() - t0, error: String(err.message || err) });
          return { type: "tool_result", tool_use_id: c.id, content: `Tool error: ${err.message || err}`, is_error: true };
        }
      }),
    );
    messages.push({ role: "user", content: results });
    emit({ type: "text_reset" });
  }
  emit({ type: "error", text: "Ran out of research rounds; showing what was found." });
}
