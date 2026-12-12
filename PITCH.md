# Pawcast OC — pitch + 2-minute demo script

## One-liner
**Pawcast is the live forecast for Orange County pets.** Claude plans the research, Tavily reads the live web, and you get a cited answer for *your* city in under a minute.

## The problem (15s)
- OC is ~1M pet households across 34 cities, and each city handles pets differently: who takes strays, licensing, beach rules.
- What hurts pets here changes daily: heat, Santa Ana winds and fire smoke, beach bacteria, coyotes, outbreaks, recalls.
- The facts exist, but they're spread across dozens of agency sites. No pet parent checks 10 sites before a walk, and nobody can think straight when their dog just ran off.

## Demo flow (record this, ~2 min)

| # | Show | Say |
|---|---|---|
| 1 | Paw Report → All of Orange County → Go | "Every morning, a million OC pet households ask: is it safe to take my dog out today?" |
| 2 | The trace filling with live Tavily calls | "Claude decides what to check. It runs searches in parallel: NWS forecast, AQI, fires, coyote alerts, outbreaks, FDA recalls. Then it opens official pages with Tavily Extract to verify." |
| 3 | Verdict banner + 5-region board (Coast, North, Central, South, Canyons) | "One county, five different days: the canyons are windy while the coast is calm. Every line is cited. It also tells you what it *couldn't* verify; no guessing." Point at the real recall it found. |
| 4 | Lost Pet SOS → fill Mochi → Start | "Now the worst moment for a pet parent." |
| 5 | Trace: crawl of animalcare.oc.gov | "OC cities send strays to different shelters. Pawcast finds the right one for *your* city, crawls the shelter site with Tavily Crawl for the lost & found pages, and only gives phone numbers and hours it actually read." |
| 6 | Shelter table → Copy post → Make flyer | "Copy-ready post, printable flyer. Your phone number and photo never leave the browser." |
| 7 | Tap 🚑 Emergency vet now | "When it's an emergency: one tap gives you 24/7 hospitals by region, with numbers read from their own sites." Tap it again: answers in ~1s from the shared cache. |
| 8 | Switch language to Tiếng Việt → Paw Report | "Santa Ana and Little Saigon are core OC communities, so Pawcast answers in Spanish and Vietnamese too." |

## Why it should win
- **Truly local:** OC agencies, OC cities, OC hazards; a county-wide board by region, or zoom into any of 34 cities.
- **Hits all three tracks:** Ready for Anything (Paw Report), City Hall Decoded (shelters, licensing), Main Street (vets, clinics, pet businesses).
- **Uses three Tavily endpoints together:** Search (news + time range + domain filters), Extract (query-focused verification), Crawl (natural-language crawl of shelter sites).
- **Trustworthy by design:** inline citations, no invented phone numbers or hours, and it says plainly what it couldn't verify.
- **Transparent agent:** every Tavily call streams to the screen as Claude makes it.
- **Built for OC's people:** English, Spanish and Vietnamese; one-tap emergency vet; share a report by text.

## Tech
Claude Opus 5.5 (adaptive thinking, parallel tool use, prompt caching) · Tavily Search / Extract / Crawl · Node server with streamed updates · plain HTML, no build step.

## What's next
Morning push alerts ("RED day in Irvine: 95°F, keep walks before 8am"), SMS lost-pet alerts to neighbors, and a feed of shelter intake photos matched against your lost pet.
