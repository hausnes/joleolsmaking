#!/usr/bin/env node
/**
 * Lagar docs/data.json til oppsummeringssida (GitHub Pages) frå data/history og data/people.json.
 *
 *   node scripts/build_site.mjs        # eller: npm run side
 *
 * Sida i docs/ les berre data.json, så ho fungerer sjølv om Pages publiserer frå /docs.
 */
import { readFile, writeFile, mkdir, copyFile, rm, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as Stats from "../app/js/stats.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = async (p) => JSON.parse(await readFile(path.join(ROOT, p), "utf8"));

const { years } = await read("data/history/index.json");
const people = await read("data/people.json");
const alias = new Map(people.flatMap((p) => p.aliases.map((a) => [a, p.name])));
const canon = (n) => alias.get(n) ?? n;

// ---------- Normalisering av bryggeri og ølnamn ----------
const BREWERIES = [
  [/^(ægir|ylir\b|årgangsylir)/i, "Ægir"],
  [/^7\s*-?\s*fjell/i, "7 Fjell"],
  [/^(aass|aas|ass)\b/i, "Aass"],
  [/^kinn/i, "Kinn"],
  [/^nøgne/i, "Nøgne Ø"],
  [/^hansa/i, "Hansa"],
  [/^voss/i, "Voss"],
  [/^mack/i, "Mack"],
  [/^haandbryggeriet/i, "Haandbryggeriet"],
  [/hausnesbrogg/i, "Hausnesbrogg & Mjøstølen"],
  [/^mjøstølen/i, "Mjøstølen"],
  [/^amundsen/i, "Amundsen"],
  [/^(krecher|kercher)/i, "Kercher"],
  [/^lervig/i, "Lervig"],
  [/^berentsen/i, "Berentsen"],
  [/^jac?k?obsen/i, "Jacobsen"],
  [/samuel smith|sam smith|^winter welcome/i, "Samuel Smith"],
  [/^lindheim/i, "Lindheim"],
  [/^eik ?& ?tid/i, "Eik & Tid"],
  [/^oslo brewing/i, "Oslo Brewing"],
  [/^grevens/i, "Grevens"],
  [/^borg/i, "Borg"],
  [/^ringnes/i, "Ringnes"],
  [/^salikatt/i, "Salikatt"],
  [/^bådin/i, "Bådin"],
  [/^monkey brew/i, "Monkey Brew"],
  [/^rygr/i, "Rygr"],
  [/^brulandselva/i, "Brulandselva"],
  [/^cb\b/i, "CB"],
  [/^delerium/i, "Delirium"],
  [/^færder/i, "Færder"],
  [/^fredrikstad/i, "Fredrikstad"],
  [/^lysefjorden/i, "Lysefjorden"],
  [/^balder/i, "Balder"],
  [/^schou/i, "Schous"],
  [/^lade gaard/i, "Lade Gaard"],
  [/^midt?fyn/i, "Midtfyns"],
  [/^grans/i, "Grans"],
  [/^to øl/i, "To Øl"],
  [/^tuborg/i, "Tuborg"],
  [/^dahl/i, "Dahls"],
  [/^austmann/i, "Austmann"],
  [/^jåttå/i, "Jåttå"],
  [/^st\.? bernad?r?us/i, "St. Bernardus"],
  [/^mikkeller/i, "Mikkeller"],
  [/^santa clausthaler/i, "Clausthaler"],
  [/^la chouffe/i, "La Chouffe"],
  [/^røros/i, "Røros"],
  [/^raa brewing/i, "Raa Brewing"],
  [/^pomona/i, "Pomona Island"],
];
const breweryOf = (b) => {
  for (const [re, name] of BREWERIES) if (re.test(b.name)) return name;
  return b.brewery ? b.brewery.replace(/\s+(bryggeri|brygghus|brewing)$/i, "").trim() : null;
};

const BEER_SYNONYMS = [
  [/jola ?gåva|jolegåva/, "jolagåva"],
  [/golden ?naked.*/, "golden naked"],
  [/winter welcome.*/, "winter welcome"],
  [/7 sortert? christmas ale/, "7 sorter christmas ale"],
  [/môdrahit/, "mødrahit"],
  [/ju?e?quad/, "julequad"],
  [/^-/, ""],
  [/\b(boks|flaske)\b/, ""],
  [/rød jul.*/, "rød jul"],
  [/^juleale$/, "jule ale"],
];
function beerKey(b, brewery) {
  let s = (b.beer ?? b.name).toLowerCase();
  if (!b.beer && brewery) {
    // 2013–2017: "Kinn Julefred" → "julefred"
    s = s.replace(/^(ægir|7\s*-?\s*fjell|aass|aas|ass|kinn|nøgne ø?|hansa|voss( felles)?(bryggeri)?|mack|haandbryggeriet|berentsen|jac?k?obsen|borg|grevens|fredrikstad|cb|delerium|lysefjorden|balder( brygg)?|schous-kjelleren|lade gaards)\s*/i, "");
  }
  s = s.replace(/\(.*?\)/g, "").replace(/\b20\d\d\b/g, "").replace(/[,.]/g, " ");
  for (const [re, to] of BEER_SYNONYMS) s = s.replace(re, to);
  s = s.replace(/\s+/g, " ").trim();
  if (brewery === "Ægir" && /ylir/.test(s) && !/årgang/.test(s)) s = "ylir";
  if (/^juleøl sterk/.test(s)) s = "juleøl sterk";
  return `${brewery ?? "?"}|${s}`;
}
const prettyKey = (k) => {
  const [br, beer] = k.split("|");
  const t = beer.replace(/(^|\s)\S/g, (c) => c.toUpperCase());
  return `${br} ${t}`;
};

const stripAbv = (s) => s.replace(/\s*\(+[\d.,]+%?\)*\s*$/, "").trim();
const displayName = (b, brewery) => {
  if (!b.beer || !brewery) return stripAbv(b.name);
  const beer = stripAbv(b.name.slice(b.name.indexOf(" - ") + 3)).replace(/^-/, "");
  return `${brewery} – ${beer.charAt(0).toUpperCase()}${beer.slice(1)}`;
};
const isHome = (b) => b.source === "heimebrygg" || /hausnesbrogg|mjøstølen|frå jarle|knuts juleknask|jolagodt/i.test(b.name);
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const sd = (a) => {
  const m = mean(a);
  return a.length > 1 ? Math.sqrt(mean(a.map((x) => (x - m) ** 2))) : 0;
};
const r2 = (x) => (x == null ? null : Math.round(x * 100) / 100);
const r3 = (x) => (x == null ? null : Math.round(x * 1000) / 1000);
const toMin = (t) => {
  if (!t) return null;
  const [h, m] = t.split(":").map(Number);
  return (h < 12 ? h + 24 : h) * 60 + m; // etter midnatt tel som same kveld
};
function pearson(xs, ys) {
  const mx = mean(xs), my = mean(ys);
  let n = 0, dx = 0, dy = 0;
  xs.forEach((x, i) => {
    n += (x - mx) * (ys[i] - my);
    dx += (x - mx) ** 2;
    dy += (ys[i] - my) ** 2;
  });
  return dx && dy ? n / Math.sqrt(dx * dy) : null;
}

// ---------- Les alle år ----------
const beers = [];
const yearRows = [];
const events = {}; // kategori -> år -> person -> tal
const catLabels = {};

for (const y of years) {
  const j = await read(`data/history/${y}.json`);
  const parts = j.participants.map(canon);
  const yb = j.beers.map((b) => {
    const brewery = breweryOf(b);
    const scores = Object.fromEntries(
      Object.entries(b.scores).filter(([, s]) => typeof s === "number").map(([p, s]) => [canon(p), s])
    );
    const vals = Object.values(scores);
    return {
      y,
      order: b.order,
      name: displayName(b, brewery),
      brewery,
      key: beerKey(b, brewery),
      abv: b.abv,
      avg: r3(b.average ?? mean(vals)),
      sd: r3(sd(vals)),
      n: vals.length,
      home: isHome(b),
      time: b.time,
      scores,
    };
  });
  beers.push(...yb);

  for (const [k, c] of Object.entries(j.categories ?? {})) {
    catLabels[k] = c.label;
    events[k] ??= {};
    events[k][y] = Object.fromEntries(Object.entries(c.counts).map(([p, v]) => [canon(p), Number(v) || 0]));
  }

  const times = yb.map((b) => toMin(b.time)).filter((t) => t != null);
  const sorted = [...yb].filter((b) => b.avg != null).sort((a, b) => b.avg - a.avg);
  yearRows.push({
    year: y,
    participants: parts,
    nBeers: yb.length,
    avg: r3(mean(yb.map((b) => b.avg).filter((a) => a != null))),
    start: times.length ? Math.min(...times) : null,
    end: times.length ? Math.max(...times) : null,
    top: sorted.slice(0, 3).map((b) => ({ name: b.name, avg: b.avg })),
    bottom: sorted.at(-1) && { name: sorted.at(-1).name, avg: sorted.at(-1).avg },
    homeCount: yb.filter((b) => b.home).length,
  });
}

// ---------- Personar ----------
const personStats = people.map((p) => {
  const mine = beers.filter((b) => b.scores[p.name] != null);
  const diffs = [], xs = [], ys = [];
  let fav = null, worst = null;
  for (const b of mine) {
    const s = b.scores[p.name];
    const others = Object.entries(b.scores).filter(([q]) => q !== p.name).map(([, v]) => v);
    if (others.length) {
      const om = mean(others);
      diffs.push(s - om);
      xs.push(s);
      ys.push(om);
    }
    if (!fav || s > fav.s || (s === fav.s && b.avg > fav.avg)) fav = { s, name: b.name, y: b.y, avg: b.avg };
    if (!worst || s < worst.s || (s === worst.s && b.avg < worst.avg)) worst = { s, name: b.name, y: b.y, avg: b.avg };
  }
  const ev = {};
  for (const [k, byYear] of Object.entries(events))
    if (k === "pulse") ev.pulse = Object.fromEntries(Object.entries(byYear).filter(([, m]) => m[p.name]).map(([y, m]) => [y, m[p.name]]));
    else ev[k] = Object.values(byYear).reduce((a, m) => a + (m[p.name] ?? 0), 0);
  const home = mine.filter((b) => b.home).map((b) => b.scores[p.name]);
  return {
    name: p.name,
    years: p.years,
    nScores: mine.length,
    mean: r3(mean(mine.map((b) => b.scores[p.name]))),
    bias: r3(mean(diffs)),
    corr: xs.length >= 15 ? r3(pearson(xs, ys)) : null,
    homeMean: home.length >= 3 ? r3(mean(home)) : null,
    fav,
    worst,
    events: ev,
  };
});

// ---------- Gjengangarar ----------
const byKey = {};
for (const b of beers) (byKey[b.key] ??= []).push(b);
const recurring = Object.entries(byKey)
  .map(([k, list]) => {
    const perYear = {};
    for (const b of list) (perYear[b.y] ??= []).push(b.avg);
    return {
      key: k,
      label: prettyKey(k),
      points: Object.entries(perYear).map(([y, a]) => ({ y: +y, avg: r3(mean(a)) })),
    };
  })
  .filter((r) => r.points.length >= 3)
  .sort((a, b) => b.points.length - a.points.length || a.label.localeCompare(b.label));

// ---------- Bryggeri ----------
const byBrew = {};
for (const b of beers) if (b.brewery) (byBrew[b.brewery] ??= []).push(b);
const breweries = Object.entries(byBrew)
  .map(([name, list]) => {
    const best = [...list].sort((a, b) => b.avg - a.avg)[0];
    return {
      name,
      n: list.length,
      years: new Set(list.map((b) => b.y)).size,
      avg: r3(mean(list.map((b) => b.avg))),
      best: { name: best.name, y: best.y, avg: best.avg },
    };
  })
  .sort((a, b) => b.n - a.n);

// ---------- Sitat (handplukka – rådata inneheld mykje som ikkje passar på ei offentleg side) ----------
const QUOTES = [
  [2013, null, "Neste år skal me faen meg eta pinnakjøt mens me drikk."],
  [2013, 11, "Bør retestast på jolaftan."],
  [2013, 4, "Mest mandig flaske."],
  [2014, 8, "«Kva er det me drikk på eigentleg?»"],
  [2014, 15, "Veldig rik i munnholo."],
  [2015, 7, "Kommunist-øl."],
  [2015, 11, "Nesten alle trekte for mangel på jul."],
  [2016, 1, "Smakte som Tyggis extra sabel."],
  [2016, 3, "Nellik er jul."],
  [2016, 15, "Dagens høgaste applaus."],
  [2017, 10, "Lukta kattemat. Men eg vil ha meir.", "Lars"],
  [2017, 20, "Spektakulært, i ein annan dimensjon.", "Lars"],
  [2017, 24, "Lars gløymde å stemme. Fekk snittet."],
  [2018, 17, "Kva veg tørkar ein seg?"],
  [2018, 11, "Den kom seg.", "Knut Marius"],
  [2019, 1, "Skal aldri meir til Danmark. Alt er drepe i kjeften.", "Jo Bjørnar"],
  [2019, 3, "Håkon gir Sørlandschips mild og fyldig paprika 5!"],
  [2019, 13, "Julebruskongen slår gjennom."],
  [2020, 6, "Pepperkake utan alkohol!"],
  [2020, 8, "Flott boks!"],
  [2021, 4, "Tjuktflytande greier. Kva er dette? Sirup?"],
  [2021, 9, "Vaniljen var veldig inspirerande."],
  [2021, 15, "Kebabpause."],
  [2022, 1, "Ikkje som originalen, men betre enn kopien."],
  [2022, 4, "Halvor har skjerpa seg sidan 2019."],
  [2022, 17, "Her var lukta betre enn smaken."],
  [2022, 15, "Det er 0,05 i glaset, dette klarar me!"],
  [2023, 1, "«Det var ikkje det verste.»", "Kjartan"],
  [2023, 12, "Pølsefest! Vanskelegare kork."],
  [2023, 15, "Eg veit ikkje kva eg drikk på lenger.", "Jo Bjørnar"],
  [2024, 1, "«Han vaks på meg.»", "Rannveig"],
  [2024, null, "Skulesystemet suger. (kl. 00:01)"],
  [2024, 16, "Pølsa sprakk."],
  [2025, 7, "God heimabrygg, dårleg jolabrygg."],
  [2025, 11, "Mamma har aldri hatt mykje sukker i saftene sine.", "Rannveig"],
  [2026, 5, "Trur aldri eg har frose mindre i Granvin.", "Stian"],
  [2026, 7, "Ikkje kjøp dei i Arna!", "Stian"],
  [2026, 10, "Mmmm. Det luktar mykje lukt.", "Rannveig"],
  [2026, 26, "Er det nokon som har lyst til å bytte halebein med meg?", "Rannveig"],
];
const quotes = QUOTES.map(([y, order, text, who]) => ({
  y,
  text,
  who: who ?? null,
  beer: order ? beers.find((b) => b.y === y && b.order === order)?.name ?? null : null,
}));

// ---------- Lineup for neste kveld (eiga side: docs/lineup.html) ----------
const STOP = new Set(["bryggeri", "brewery", "brewing", "company", "og", "and", "&", "ba"]);
const tokens = (s) =>
  new Set(
    String(s ?? "")
      .toLowerCase()
      .replace(/\(.*?\)/g, " ")
      .replace(/\b(19|20)\d\d\b/g, " ")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .split(" ")
      .filter((t) => t && !STOP.has(t) && !/^\d+$/.test(t))
  );
const sameSet = (a, b) => a.size > 0 && a.size === b.size && [...a].every((t) => b.has(t));

/** Har me smakt dette før? Same bryggeri og same ølnamn (utan årstal), eller treff i historyNames. */
function previousOf({ name, producer, historyNames }, year) {
  const brewery = breweryOf({ name, brewery: producer });
  const nameTok = tokens(name);
  for (const t of tokens(brewery)) nameTok.delete(t);
  for (const t of tokens(producer)) nameTok.delete(t);
  const prev = beers.filter((b) => {
    if (b.y >= year) return false;
    const part = b.name?.split(" – ")[1]?.toLowerCase(); // tom del ville ha treft alle øl frå bryggeriet
    if (part && historyNames?.some((h) => h.toLowerCase().includes(part) && b.brewery === brewery)) return true;
    if (b.brewery !== brewery) return false;
    const bt = tokens(b.name.includes(" – ") ? b.name.split(" – ")[1] : b.name);
    for (const t of tokens(brewery)) bt.delete(t);
    return sameSet(bt, nameTok);
  });
  const fromBrewery = beers.filter((b) => b.y < year && b.brewery === brewery);
  return {
    brewery,
    history: prev.map((b) => ({ y: b.y, avg: b.avg, name: b.name })),
    breweryRecord: fromBrewery.length ? { n: fromBrewery.length, avg: r3(mean(fromBrewery.map((b) => b.avg))) } : null,
  };
}

async function buildLineup(year) {
  const l = await read(`data/lineup/${year}.json`);
  const imgDir = path.join(ROOT, "docs", "lineup-img");
  await rm(imgDir, { recursive: true, force: true });
  await mkdir(imgDir, { recursive: true });
  const items = [];
  for (const entry of l.beers) {
    let it;
    if (entry.vinmonopoletId) {
      const p = await read(`data/products/${entry.vinmonopoletId}.json`);
      it = {
        id: p.id,
        name: p.name,
        producer: p.producer,
        country: p.country,
        district: p.district,
        style: p.style,
        abv: p.abv,
        volumeCl: p.volumeCl,
        price: p.price,
        smell: p.smell,
        taste: p.taste,
        characteristics: p.characteristics,
        url: p.url,
        image: p.image,
        home: false,
      };
    } else {
      it = {
        id: entry.name.toLowerCase().replace(/[^a-z0-9æøå]+/g, "-"),
        name: entry.name,
        producer: entry.brewery,
        style: entry.style,
        abv: entry.abv,
        description: entry.description,
        url: entry.untappdUrl ?? entry.url ?? null,
        image: entry.image,
        home: entry.source === "heimebrygg",
      };
    }
    if (it.image) {
      it.photo = it.home || it.image.includes(".own."); // eige mobilbilete, ikkje produktbilete på kvit bakgrunn
      const ext = path.extname(it.image);
      const file = `${it.id.replace(/æ/g, "ae").replace(/ø/g, "o").replace(/å/g, "a")}${ext}`; // ASCII-filnamn for GitHub Pages
      await copyFile(path.join(ROOT, "data", it.image), path.join(imgDir, file));
      it.image = `lineup-img/${file}`;
    }
    Object.assign(it, previousOf({ name: it.name, producer: it.producer, historyNames: entry.historyNames }, year));
    items.push(it);
  }
  // Er kvelden gjennomført? Då får kvart øl resultatet sitt.
  const ev = await readEvents(year);
  if (ev) {
    const order = tastingOrder(ev);
    const ranked = [...order].filter((b) => b.avg != null).sort((a, b) => b.avg - a.avg);
    for (const [i, it] of items.entries()) {
      const entry = l.beers[i];
      const e = order.find((b) => (entry.vinmonopoletId ? b.vinmonopoletId === entry.vinmonopoletId : b.name === entry.name));
      if (e) it.result = { nr: e.nr, time: localTime(e.startedAt), avg: r3(e.avg), rank: ranked.indexOf(e) + 1 };
    }
  }
  return { year: l.year, participants: ev?.participants ?? l.participants, done: !!ev, beers: items };
}

// ---------- Kveldsrapport (eiga side: docs/kveld.html) ----------
const localTime = (iso) =>
  new Date(iso).toLocaleTimeString("nb-NO", { timeZone: "Europe/Oslo", hour: "2-digit", minute: "2-digit" });

async function readEvents(year) {
  try {
    return await read(`data/events/${year}.json`);
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}

/** Ferdige øl i rekkjefølgja dei vart sjekka inn, med nummer og snitt. */
function tastingOrder(ev) {
  return ev.beers
    .filter((b) => b.startedAt && b.status === "done")
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))
    .map((b, i) => ({ ...b, nr: i + 1, avg: Stats.beerAverage(b) }));
}

// Sitat frå registreringa som ikkje passar på ei offentleg side (blir ikkje med i kveldsrapporten)
const HIDDEN_QUOTES = new Set(["Ska noko te å gjera eit overgrep då."]);
// Sitat som blir med, men i sensurert form
const CENSORED_QUOTES = { "Glitterfitta.": "Glitterf***a." };

const asciiFile = (s) => s.toLowerCase().replace(/æ/g, "ae").replace(/ø/g, "o").replace(/å/g, "a").replace(/[^a-z0-9.]+/g, "-");

async function buildEvening(year) {
  const ev = await readEvents(year);
  if (!ev) return null;
  const dir = path.join(ROOT, "docs", "kveld", String(year));
  await rm(dir, { recursive: true, force: true });
  await mkdir(path.join(dir, "img"), { recursive: true });

  const order = tastingOrder(ev);
  const byId = Object.fromEntries(order.map((b) => [b.id, b]));
  const ranked = order.filter((b) => b.avg != null).sort((a, b) => b.avg - a.avg);
  const allTime = beers.filter((b) => b.avg != null).sort((a, b) => b.avg - a.avg);
  const histYear = beers.filter((b) => b.y === year);

  const list = [];
  for (const b of order) {
    let image = null;
    if (b.image) {
      const file = asciiFile(path.basename(b.image).replace(".own.", "."));
      await copyFile(path.join(ROOT, "data", b.image), path.join(dir, "img", file));
      image = `img/${file}`;
    }
    const hist = histYear.find((h) => h.order === b.nr);
    const { brewery, history: prev, breweryRecord } = previousOf({ name: b.name, producer: b.brewery, historyNames: b.historyNames }, year);
    const vals = Stats.givenScores(b).map(([, v]) => v);
    list.push({
      nr: b.nr,
      id: b.id,
      name: b.name,
      producer: b.brewery,
      brewery,
      style: b.style ?? null,
      abv: b.abv ?? null,
      volumeCl: b.volumeCl ?? null,
      litrePrice: b.litrePrice ?? null,
      country: b.country ?? null,
      home: b.source === "heimebrygg",
      source: b.source ?? null,
      desc: b.description ?? ([b.smell, b.taste].filter(Boolean).join(" ") || null),
      url: b.untappdUrl ?? b.url ?? null,
      image,
      photo: !!b.image && (b.source !== "pol" || b.image.includes(".own.")),
      start: b.startedAt,
      end: b.revealedAt ?? null,
      scores: Object.fromEntries(ev.participants.map((p) => [p, typeof b.scores?.[p] === "number" ? b.scores[p] : null])),
      avg: r3(b.avg),
      sd: r3(sd(vals)),
      rank: ranked.indexOf(b) + 1,
      allTimeRank: hist ? allTime.indexOf(hist) + 1 : null,
      prev: prev.map(({ y, avg }) => ({ y, avg })),
      breweryRecord,
    });
  }

  const photoDir = path.join(ROOT, "data", "photos");
  const photos = (await readdir(photoDir).catch(() => []))
    .filter((f) => f.startsWith(`${year}-`) && /\.(jpe?g|png|webp)$/i.test(f))
    .sort();
  for (const f of photos) await copyFile(path.join(photoDir, f), path.join(dir, f));
  // Bilete/GIF-ar i tidslinja: data/photos/<år>.json { timeline: [{ file, caption, at? }] }.
  // Utan «at» hamnar dei rett før «Kvelden er over».
  const moments = ((await read(`data/photos/${year}.json`).catch(() => null))?.timeline ?? [])
    .map(({ file, caption = "", at = null }) => ({ file, caption, at }));
  for (const m of moments) await copyFile(path.join(photoDir, m.file), path.join(dir, m.file));

  const state = { ...ev, beers: ev.beers };
  const awards = Stats.awards(state).map(({ beers: bs, ...a }) => ({
    ...a,
    nrs: bs?.map((x) => byId[x.id]?.nr).filter(Boolean),
  }));
  const yr = yearRows.find((r) => r.year === year);
  const yearsByAvg = [...yearRows].sort((a, b) => b.avg - a.avg);

  // Tidlegare snitt per person (alle år før), for samanlikning
  const before = Object.fromEntries(
    ev.participants.map((p) => {
      const v = beers.filter((b) => b.y < year && b.scores[canon(p)] != null).map((b) => b.scores[canon(p)]);
      return [p, v.length ? { mean: r3(mean(v)), n: v.length } : null];
    })
  );

  return {
    year,
    chapter: years.indexOf(year) + 1,
    date: new Date(order[0]?.startedAt ?? ev.updatedAt).toLocaleDateString("sv-SE", { timeZone: "Europe/Oslo" }),
    participants: ev.participants,
    newcomers: ev.participants.filter((p) => !people.find((q) => q.name === canon(p))?.years.some((y) => y < year)),
    photos,
    moments,
    beers: list,
    incidents: ev.incidents
      .filter((i) => i.person)
      .map((i) => ({ type: i.type, person: i.person, at: i.at, nr: byId[i.beerId]?.nr ?? null }))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
    quotes: ev.quotes
      .filter((q) => !HIDDEN_QUOTES.has(q.text.trim()))
      .map((q) => ({ text: CENSORED_QUOTES[q.text.trim()] ?? q.text, person: q.person, at: q.at, nr: byId[q.beerId]?.nr ?? null }))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
    pulse: Stats.pulseRounds(ev).map((r) => ({ label: r.label, at: r.at, values: r.values })),
    awards,
    before,
    context: {
      yearRank: yearsByAvg.findIndex((r) => r.year === year) + 1,
      nYears: yearRows.length,
      avg: yr?.avg ?? null,
      allTimeBeers: allTime.length,
      prevYear: yearRows.find((r) => r.year === year - 1) ?? null,
    },
  };
}

await mkdir(path.join(ROOT, "docs"), { recursive: true });

// Lineupen: neste års lineup om han finst (teaser), elles den siste (med resultat).
const lineupYears = (await readdir(path.join(ROOT, "data", "lineup")))
  .map((f) => Number(f.replace(/\.json$/, "")))
  .filter(Boolean)
  .sort((a, b) => a - b);
let lineupNext = null;
let lineupDone = null;
if (lineupYears.length) {
  const lineup = await buildLineup(lineupYears.at(-1));
  await writeFile(path.join(ROOT, "docs", "lineup.json"), JSON.stringify(lineup));
  if (lineup.year > years.at(-1)) lineupNext = { year: lineup.year, nBeers: lineup.beers.length, nPeople: lineup.participants.length };
  else lineupDone = lineup.year;
  console.log(`docs/lineup.json (${lineup.year}): ${lineup.beers.length} øl, ${lineup.beers.filter((b) => b.history.length).length} smakt før`);
}

// Kveldsrapportar for alle år som er registrerte i appen
const evenings = [];
for (const y of years) {
  const e = await buildEvening(y);
  if (!e) continue;
  await writeFile(path.join(ROOT, "docs", "kveld", String(y), "data.json"), JSON.stringify(e));
  evenings.push({ year: y, photo: e.photos[0] ? `kveld/${y}/${e.photos[0]}` : null });
  console.log(`docs/kveld/${y}/: ${e.beers.length} øl, ${e.quotes.length} sitat, ${e.incidents.length} hendingar, ${e.photos.length} bilete`);
}
await writeFile(path.join(ROOT, "docs", "kveld", "index.json"), JSON.stringify({ years: evenings.map((e) => e.year) }));

const out = {
  generated: new Date().toISOString().slice(0, 10),
  years: yearRows,
  catLabels,
  events,
  beers: beers.map(({ key, ...b }) => b),
  people: personStats.sort((a, b) => b.years.length - a.years.length || b.nScores - a.nScores),
  recurring,
  breweries,
  quotes,
  lineupNext,
  lineupDone,
  evenings,
};
await writeFile(path.join(ROOT, "docs", "data.json"), JSON.stringify(out));
console.log(
  `docs/data.json: ${yearRows.length} år, ${beers.length} øl, ${recurring.length} gjengangarar, ${breweries.length} bryggeri`
);
