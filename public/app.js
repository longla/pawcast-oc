const OC_CITIES = ["Aliso Viejo","Anaheim","Brea","Buena Park","Costa Mesa","Cypress","Dana Point","Fountain Valley","Fullerton","Garden Grove","Huntington Beach","Irvine","La Habra","La Palma","Laguna Beach","Laguna Hills","Laguna Niguel","Laguna Woods","Lake Forest","Los Alamitos","Mission Viejo","Newport Beach","Orange","Placentia","Rancho Santa Margarita","San Clemente","San Juan Capistrano","Santa Ana","Seal Beach","Stanton","Tustin","Villa Park","Westminster","Yorba Linda","Ladera Ranch (unincorporated)","Rossmoor (unincorporated)","Coto de Caza (unincorporated)","Trabuco Canyon (unincorporated)"];

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const threadFor = (m) => $(`.thread[data-mode="${m}"]`);
let mode = "report";
let busy = false;
let chatHistory = [];
let lastLost = null;

$("#form-report .city-select").innerHTML =
  `<option value="All of Orange County" selected>All of Orange County</option><optgroup label="Or one city">${OC_CITIES.map((c) => `<option>${c}</option>`).join("")}</optgroup>`;
$("#form-lost .city-select").innerHTML =
  `<option value="" selected disabled>Choose the city…</option>${OC_CITIES.map((c) => `<option>${c}</option>`).join("")}`;
$("#form-lost .city-select").required = true;

for (const tab of $$(".tab")) {
  tab.addEventListener("click", () => {
    mode = tab.dataset.mode;
    $$(".tab").forEach((t) => {
      t.classList.toggle("active", t === tab);
      t.setAttribute("aria-selected", t === tab);
    });
    $$(".mode-form").forEach((f) => f.classList.toggle("active", f.dataset.mode === mode));
    $$(".thread").forEach((t) => (t.hidden = t.dataset.mode !== mode));
    $("#empty").hidden = !!threadFor(mode).children.length;
    if (innerWidth <= 860) scrollTo({ top: 0 });
  });
}

$("#form-lost [name=photo]").addEventListener("change", (e) => {
  const file = e.target.files[0];
  const img = $(".drop-preview");
  img.hidden = !file;
  if (file) img.src = URL.createObjectURL(file);
  $(".drop-text").firstChild.textContent = `${t(file ? "📷 Change photo" : "📷 Add a photo")} `;
});

function switchMode(m) {
  $(`.tab[data-mode="${m}"]`).click();
}

const EMERGENCY_Q =
  "EMERGENCY: my pet needs a vet right now. Which 24/7 emergency animal hospitals in Orange County are open right now? Group them by region (North, Central, Coast, South) with city, phone and address from their official sites, and tell me what to do on the way.";
function emergency() {
  if (busy) return;
  switchMode("ask");
  nextLabel = t("🚑 Emergency vet");
  $("#form-ask [name=question]").value = EMERGENCY_Q;
  $("#form-ask").requestSubmit();
}
let nextLabel = null;
$("#emergency").addEventListener("click", emergency);
for (const li of $$(".win li")) {
  li.addEventListener("click", () => (li.dataset.go === "emergency" ? emergency() : switchMode(li.dataset.go)));
}

for (const b of $$(".examples button")) {
  b.addEventListener("click", () => {
    $("#form-ask [name=question]").value = b.lastChild.textContent.trim();
    $("#form-ask").requestSubmit();
  });
}
$("#form-ask [name=question]").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $("#form-ask").requestSubmit();
  }
});
$("#new-chat").addEventListener("click", () => {
  chatHistory = [];
  threadFor("ask").innerHTML = "";
  $("#empty").hidden = false;
  $("#new-chat").hidden = true;
});

function readFields(form) {
  const fields = {};
  for (const el of form.elements) {
    if (!el.name || el.dataset.local || el.type === "file" || el.type === "radio" || el.type === "checkbox") continue;
    if (el.value.trim()) fields[el.name] = el.value.trim();
  }
  for (const fs of $$("fieldset.chips", form)) {
    fields[fs.dataset.name] = $$("input:checked", fs).map((i) => i.value).join(", ") || "staying in";
  }
  return fields;
}

for (const form of $$(".mode-form")) {
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    const fields = readFields(form);
    if (form.dataset.mode === "ask" && !fields.question) return form.question.focus();
    if (form.dataset.mode === "lost") lastLost = { ...fields, phone: form.phone.value.trim(), photo: form.photo.files[0] };
    const label = nextLabel || summarize(form.dataset.mode, fields, form);
    nextLabel = null;
    await run(form.dataset.mode, fields, label);
    if (form.dataset.mode === "ask") form.question.value = "";
  });
}

const TOOL_META = {
  web_search: { icon: "🔎", label: (i) => `${t("Searching")} “${i.query}”${i.time_range ? ` · past ${i.time_range}` : ""}${i.include_domains?.length ? ` · ${i.include_domains.join(", ")}` : ""}` },
  read_page: { icon: "📄", label: (i) => `${t("Reading")} ${(i.urls || []).map(host).join(", ")}` },
  crawl_site: { icon: "🕸️", label: (i) => `${t("Crawling")} ${host(i.url)} — ${i.instructions || ""}` },
};

function host(u) {
  try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; }
}

function summarize(mode, f, form) {
  const chips = (name) => $$(`fieldset[data-name="${name}"] input:checked + span`, form).map((s) => s.textContent.replace(/^\S+\s/, "")).join(", ");
  if (mode === "report") return `${t("☀️ Paw Report")} · ${form.city.selectedOptions[0].textContent} · ${chips("pet")} · ${chips("plans")}`;
  if (mode === "lost") return `🚨 ${t("Lost")}: ${chips("species")}${f.name ? ` “${f.name}”` : ""} · ${t("last seen")} ${f.where || "?"}, ${f.city}`;
  return `💬 ${f.question}`;
}

async function run(m, fields, label) {
  busy = true;
  document.body.classList.add("busy");
  const lang = curLang();
  const goBtn = $(`#form-${m} .go[type=submit]`);
  const goKey = toEn(goBtn.textContent.trim());
  goBtn.textContent = t("⏳ Checking the live web…");
  const thread = threadFor(m);
  if (mode === m) $("#empty").hidden = true;
  if (m !== "ask") thread.innerHTML = "";
  const turn = $("#turn-tpl").content.firstElementChild.cloneNode(true);
  thread.append(turn);
  turn.dataset.lang = lang;
  turn.rerun = () => run(m, fields, label);
  $(".q", turn).textContent = label;
  $(".status", turn).textContent = t("Starting…");
  turn.scrollIntoView({ behavior: "smooth", block: "start" });

  const steps = $(".steps", turn);
  $(".trace-head", turn).addEventListener("click", () => $(".trace", turn).classList.toggle("collapsed"));
  const status = $(".status", turn);
  const answerEl = $(".answer", turn);
  const sources = new Map();
  const t0 = performance.now();
  let text = "";
  let raf = 0;
  let locked = null;
  const render = () => {
    raf = 0;
    renderAnswer(m, text, turn);
  };

  try {
    const res = await fetch("/api/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: m, fields, lang: $("#lang").value, history: m === "ask" ? chatHistory : [], code: localStorage.getItem(CODE_KEY) || undefined }),
    });
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n\n")) >= 0) {
        const line = buf.slice(0, i).replace(/^data: /, "");
        buf = buf.slice(i + 2);
        if (!line) continue;
        const ev = JSON.parse(line);
        if (ev.type === "prompt") {
          if (m === "ask") chatHistory.push({ role: "user", content: ev.text });
        } else if (ev.type === "status") {
          status.textContent = t(ev.text);
        } else if (ev.type === "tool_start") {
          const meta = TOOL_META[ev.name] || { icon: "🛠️", label: () => ev.name };
          const li = document.createElement("li");
          li.id = `s-${ev.id}`;
          li.className = "step running";
          li.innerHTML = `<span class="ic">${meta.icon}</span><span class="lbl"></span><span class="meta"><span class="spin"></span></span><div class="srcs"></div>`;
          $(".lbl", li).textContent = meta.label(ev.input || {});
          steps.append(li);
          status.textContent = t("Sniffing around the live web…");
        } else if (ev.type === "tool_done") {
          const li = document.getElementById(`s-${ev.id}`);
          if (!li) continue;
          li.classList.remove("running");
          const meta = $(".meta", li);
          if (ev.error) {
            li.classList.add("err");
            meta.textContent = "failed";
          } else {
            meta.textContent = `${(ev.ms / 1000).toFixed(1)}s · ${ev.sources.length} sources`;
            const box = $(".srcs", li);
            for (const s of ev.sources.slice(0, 6)) {
              sources.set(s.url, s);
              const a = document.createElement("a");
              a.href = s.url;
              a.target = "_blank";
              a.rel = "noopener";
              a.textContent = host(s.url);
              a.title = s.title || s.url;
              box.append(a);
            }
          }
        } else if (ev.type === "text_reset") {
          text = "";
          answerEl.innerHTML = "";
        } else if (ev.type === "text") {
          if (!text) {
            status.textContent = t("Writing your answer…");
            $(".trace", turn).classList.add("collapsed");
            requestAnimationFrame(() => $(".trace", turn).scrollIntoView({ behavior: "smooth", block: "start" }));
          }
          text += ev.delta;
          if (!raf) raf = requestAnimationFrame(render);
        } else if (ev.type === "done") {
          const secs = ((performance.now() - t0) / 1000).toFixed(0);
          const fresh = ev.cachedMin != null ? fmt(lang).ago(ev.cachedMin || "<1") : `${secs}s`;
          $(".stats", turn).textContent = fmt(lang).stats(ev.toolCalls, sources.size, fresh, ev.model);
          $(".trace", turn).classList.add("finished");
          status.textContent = fmt(lang).researched(ev.toolCalls, sources.size, fresh);
        } else if (ev.type === "locked") {
          locked = ev.reason;
        } else if (ev.type === "error") {
          const p = document.createElement("p");
          p.className = "error";
          p.textContent = ev.text;
          turn.append(p);
        }
      }
    }
  } catch (err) {
    const p = document.createElement("p");
    p.className = "error";
    p.textContent = `${t("Connection problem")}: ${err.message}`;
    turn.append(p);
  } finally {
    if (locked) {
      turn.remove();
      if (mode === m && !thread.children.length) $("#empty").hidden = false;
      goBtn.textContent = t(goKey);
      busy = false;
      document.body.classList.remove("busy");
      if (locked === "wrong") localStorage.removeItem(CODE_KEY);
      askCode(locked).then((code) => code && run(m, fields, label));
      return;
    }
    const trace = $(".trace", turn);
    if (!trace.classList.contains("finished")) {
      trace.classList.add("finished", "failed");
      status.textContent = t(text ? "Stopped early. The answer may be incomplete." : "Something went wrong. Please try again.");
    }
    goBtn.textContent = t(goKey);
    renderAnswer(m, text, turn);
    if (m === "ask" && text) {
      chatHistory.push({ role: "assistant", content: text });
      $("#new-chat").hidden = false;
    }
    if (m === "lost" && text) addLostActions(turn, text);
    if (m !== "lost" && text) addShare(turn, m, fields);
    busy = false;
    document.body.classList.remove("busy");
  }
}

const CODE_KEY = "pawcast-code";
const CODE_MSG = {
  need: "Live checks on this hosted demo need an access code. Enter yours to continue, or watch the 2-minute demo video.",
  wrong: "That code didn't work. Please check it and try again.",
  tooMany: "Too many wrong codes. Please try again in an hour.",
  ended: "Live checks are turned off for now. Thanks for trying Pawcast OC!",
};

// Resolves with the code to retry with, or null if the visitor cancels.
function askCode(reason) {
  const wrap = $("#code-wrap"), input = $("#code-input");
  const canEnter = reason === "need" || reason === "wrong";
  $(".code-msg", wrap).textContent = t(CODE_MSG[reason] || CODE_MSG.need);
  input.hidden = $("#code-ok").hidden = !canEnter;
  $(".code-contact", wrap).hidden = reason === "ended";
  $("#code-cancel").textContent = t(canEnter ? "Cancel" : "Close");
  input.value = "";
  wrap.hidden = false;
  (canEnter ? input : $("#code-cancel")).focus();
  return new Promise((resolve) => {
    const done = (code) => {
      wrap.hidden = true;
      $("#code-form").onsubmit = $("#code-cancel").onclick = wrap.onclick = null;
      resolve(code);
    };
    $("#code-form").onsubmit = (e) => {
      e.preventDefault();
      const code = input.value.trim();
      if (!code) return input.focus();
      localStorage.setItem(CODE_KEY, code);
      done(code);
    };
    $("#code-cancel").onclick = () => done(null);
    wrap.onclick = (e) => {
      if (e.target === wrap) done(null);
    };
  });
}
addEventListener("keydown", (e) => e.key === "Escape" && !$("#code-wrap").hidden && $("#code-cancel").click());

const VERDICT_WORDS = {
  English: { green: "Good to go", yellow: "Go, with care", red: "Keep it short" },
  Spanish: { green: "Todo bien", yellow: "Con precaución", red: "Salidas cortas" },
  Vietnamese: { green: "An toàn", yellow: "Cẩn thận", red: "Hạn chế ra ngoài" },
};

function addShare(turn, m, fields) {
  const actions = $(".actions", turn);
  actions.hidden = false;
  const b = document.createElement("button");
  b.className = "go ghost";
  b.textContent = t("📤 Share");
  b.onclick = async () => {
    const lines = [m === "report" ? `🐾 Pawcast OC · ${fields.city || "All of Orange County"}` : "🐾 Pawcast OC"];
    const v = $(".verdict", turn);
    if (!v.hidden) lines.push(`${$(".word", v).textContent}: ${$(".headline", v).textContent}`);
    for (const r of $$(".region", turn)) lines.push(`• ${$(".rname", r).textContent} ${$(".rlevel", r).textContent}: ${$(".rwhy", r).textContent}`);
    if (lines.length === 1) lines.push($(".answer", turn).innerText.slice(0, 600));
    lines.push(t("Live from the web via Claude + Tavily"));
    const text = lines.join("\n");
    if (navigator.share) {
      try { await navigator.share({ text }); return; } catch {}
    }
    await navigator.clipboard.writeText(text);
    b.textContent = t("✅ Copied");
  };
  actions.append(b);
}

function renderAnswer(m, text, turn) {
  let body = text;
  const verdictEl = $(".verdict", turn);
  if (m === "report") {
    const match = body.match(/^\s*VERDICT:\s*(GREEN|YELLOW|RED)\s*\|?\s*(.*)$/m);
    if (match) {
      body = body.replace(match[0], "");
      const level = match[1].toLowerCase();
      const word = VERDICT_WORDS[turn.dataset.lang || curLang()][level];
      verdictEl.hidden = false;
      verdictEl.className = `verdict ${level}`;
      verdictEl.innerHTML = `<div class="light"></div><div><div class="word">${word}</div><div class="headline"></div></div>`;
      $(".headline", verdictEl).textContent = match[2];
    }
  }
  if (m === "report") {
    const regions = [...body.matchAll(/^\s*REGION:\s*([^|]+?)\s*\|\s*(GREEN|YELLOW|RED)\s*\|?\s*(.*)$/gm)];
    body = body.replace(/^\s*REGION:.*$/gm, "");
    let board = $(".regions", turn);
    const sig = JSON.stringify(regions.map((r) => r.slice(1)));
    if (regions.length && board?.dataset.sig !== sig) {
      if (!board) {
        board = document.createElement("div");
        board.className = "regions";
        verdictEl.after(board);
      }
      board.dataset.sig = sig;
      board.innerHTML = "";
      for (const [, name, level, why] of regions) {
        const card = document.createElement("div");
        card.className = `region ${level.toLowerCase()}`;
        card.innerHTML = `<div class="rname"></div><div class="rlevel">${level}</div><div class="rwhy"></div>`;
        $(".rname", card).textContent = name;
        $(".rwhy", card).textContent = why;
        board.append(card);
      }
    }
  }
  const phone = lastLost?.phone;
  if (m === "lost" && phone) body = body.replaceAll("[PHONE]", phone);
  const html = DOMPurify.sanitize(marked.parse(body), { ADD_ATTR: ["target"] });
  const el = $(".answer", turn);
  el.innerHTML = html;
  for (const a of $$("a", el)) {
    a.target = "_blank";
    a.rel = "noopener";
  }
  for (const pre of $$("pre", el)) {
    if (pre.querySelector("code.language-post")) pre.classList.add("post");
  }
}

function addLostActions(turn, text) {
  const actions = $(".actions", turn);
  actions.hidden = false;
  actions.innerHTML = "";
  const post = text.match(/```post\s*([\s\S]*?)```/);
  if (post) {
    const b = document.createElement("button");
    b.className = "go";
    b.textContent = t("📋 Copy post");
    b.onclick = async () => {
      await navigator.clipboard.writeText(post[1].trim().replaceAll("[PHONE]", lastLost.phone || "[PHONE]"));
      b.textContent = t("✅ Copied");
    };
    actions.append(b);
  }
  const f = document.createElement("button");
  f.className = "go urgent";
  f.textContent = t("🖨️ Make flyer");
  f.onclick = () => openFlyer();
  actions.append(f);
}

function closeFlyer() {
  $("#flyer-wrap").hidden = true;
}
$("#flyer-wrap").addEventListener("click", (e) => e.target.id === "flyer-wrap" && closeFlyer());
addEventListener("keydown", (e) => e.key === "Escape" && closeFlyer());

const langSel = $("#lang");
const fitLang = () => {
  const short = matchMedia("(max-width: 860px)").matches;
  for (const o of langSel.options) {
    o.dataset.long ??= o.textContent;
    o.textContent = short ? o.dataset.short : o.dataset.long;
  }
};
const saved = localStorage.getItem("pawcast-lang");
if (saved && FMT[saved]) langSel.value = saved;
fitLang();
translateDom();
matchMedia("(max-width: 860px)").addEventListener("change", fitLang);

langSel.addEventListener("change", () => {
  const lang = curLang();
  localStorage.setItem("pawcast-lang", lang);
  translateDom(lang);
  for (const turn of $$(".thread .turn")) {
    $(".rerun", turn)?.remove();
    if (turn.dataset.lang === lang || !turn.rerun || turn !== turn.parentElement.lastElementChild) continue;
    const b = document.createElement("button");
    b.className = "go ghost rerun";
    b.textContent = fmt(lang).rerun;
    b.onclick = () => { if (busy) return; b.remove(); turn.rerun(); };
    const actions = $(".actions", turn);
    actions.hidden = false;
    actions.prepend(b);
  }
});

function openFlyer() {
  const l = lastLost || {};
  const fly = $("#flyer");
  const photo = l.photo ? URL.createObjectURL(l.photo) : "";
  fly.innerHTML = `
    <div class="fl-top">${fmt().flyerTop(t(l.species || "dog"))}</div>
    ${photo ? `<img src="${photo}" alt="" />` : `<div class="fl-nophoto">${t("Add a photo in the form to include it here")}</div>`}
    <div class="fl-name"></div>
    <div class="fl-desc"></div>
    <div class="fl-where"></div>
    <div class="fl-notes"></div>
    <div class="fl-call">${t("PLEASE CALL")} <span></span></div>
    <div class="fl-foot">${t("Do not chase — call us. Made with Pawcast OC")}</div>`;
  $(".fl-name", fly).textContent = l.name || "";
  $(".fl-desc", fly).textContent = [l.breed, l.color, l.collar].filter(Boolean).join(" · ");
  $(".fl-where", fly).textContent = `${t("Last seen")} ${l.where || ""}, ${l.city || ""} — ${l.when || ""}`;
  $(".fl-notes", fly).textContent = l.notes || "";
  $(".fl-call span", fly).textContent = l.phone || "[your phone]";
  $("#flyer-wrap").hidden = false;
  $("#print").focus();
}
$("#print").onclick = () => window.print();
$("#close-flyer").onclick = closeFlyer;

fetch("/api/health").then((r) => r.json()).then((h) => {
  const missing = [!h.anthropic && "ANTHROPIC_API_KEY", !h.tavily && "TAVILY_API_KEY"].filter(Boolean);
  if (!missing.length) return;
  const bar = document.createElement("div");
  bar.className = "keybar";
  bar.textContent = `Add ${missing.join(" and ")} to pawcast-oc/.env, then restart the server.`;
  document.body.prepend(bar);
});
