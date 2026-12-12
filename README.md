# 🐾 Pawcast OC

**🟢 Live app:** https://pawcast-oc.vercel.app (live checks need an access code; closed after 4:00 PM PT Dec 12, 2026) · **▶ Demo:** https://longla.github.io/pawcast-oc/ · **🎥 Video (1:48):** https://longla.github.io/pawcast-oc/demo/pawcast-oc-demo.mp4

**The live forecast for Orange County pets.** Claude Opus 5.5 + Tavily live web, built at Claude Community × Tavily Build Day, Orange County.

OC has ~1M pet households, 34 cities, a patchwork of shelter jurisdictions, and a climate that can hurt pets fast: heat, Santa Ana fire smoke, beach bacteria, coyotes, fireworks, and outbreaks. The information exists, but it's scattered across dozens of agency sites and changes daily. Pawcast pulls it together live for your city.

| Mode | Track | What it does |
|---|---|---|
| ☀️ **Paw Report** | Ready for Anything | County-wide GREEN / YELLOW / RED board for 5 OC regions (or any one city) for taking your pet out today: heat, AQI and smoke, fires, beach water, wildlife, outbreaks, recalls, events, with a best walk window |
| 🚨 **Lost Pet SOS** | City Hall Decoded | Finds which shelter takes strays for *your* city (verified on official pages), neighbor shelters, where to post, a 2-hour plan, a copy-ready post, and a printable flyer |
| 💬 **Ask Pawcast** | Main Street + City Hall | Licensing, rules, emergency vets, clinics, pet-friendly places, answered live with citations |
| 🚑 **Emergency vet now** | Ready for Anything | One tap: 24/7 OC emergency hospitals by region, phones read from their own sites, what to do on the way |

Also: **English / Español / Tiếng Việt** answers (Santa Ana and Little Saigon are core OC communities), a **Share** button that turns a report into a text message, and a 20-minute shared cache so repeat questions answer in about a second.

## How it works

```
Browser ──POST /api/run──▶ server.mjs ──▶ agent.mjs (Claude tool loop)
   ▲                                         │
   │  SSE: tool_start / tool_done / text      ├─ web_search  → Tavily Search (advanced, news, time_range, domains)
   └──────────────────────────────────────────├─ read_page   → Tavily Extract (query-focused chunks)
                                              └─ crawl_site  → Tavily Crawl (natural-language instructions)
```

- Claude plans parallel searches, verifies details on official pages, then writes a cited answer. Every Tavily call streams to the UI as it happens.
- Hard rule in the prompt: no phone numbers, hours, or fees unless a source shows them.
- The phone number and photo for the lost-pet flyer stay in the browser.

## Run

```bash
cp .env.example .env   # add ANTHROPIC_API_KEY and TAVILY_API_KEY
npm install
npm start              # http://localhost:4317
```
