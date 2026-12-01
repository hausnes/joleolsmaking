#!/usr/bin/env node
/**
 * Gjer kvelden i data/events/<år>.json (frå registreringsappen) om til eit vanleg historikkår
 * i data/history/<år>.json, og oppdaterer data/history/index.json og data/people.json.
 *
 *   node scripts/import_events.mjs 2026      # eller: npm run avslutt -- 2026
 *
 * Køyr `npm run side` etterpå for å oppdatere oppsummeringssida.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CATEGORIES } from "../app/js/stats.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = async (p) => JSON.parse(await readFile(path.join(ROOT, p), "utf8"));
const write = (p, data) => writeFile(path.join(ROOT, p), JSON.stringify(data, null, 2) + "\n", "utf8");

const year = Number(process.argv[2] ?? new Date().getFullYear());
const ev = await read(`data/events/${year}.json`);

// Kort bryggerinamn, slik dei står i reknearket
const BREWERY_SHORT = [
  [/^hansa/i, "Hansa"],
  [/hausnesbrogg/i, "Hausnesbrogg&Mjøstølen bryggeri"],
  [/^mjøstølen/i, "Mjøstølen bryggeri"],
  [/^nøgne/i, "Nøgne Ø"],
  [/achouffe/i, "La Chouffe"],
  [/^raa brewing/i, "Raa Brewing"],
  [/^pomona/i, "Pomona Island"],
];
const shortBrewery = (b) => {
  for (const [re, name] of BREWERY_SHORT) if (re.test(b.brewery ?? "")) return name;
  return (b.brewery ?? "")
    .replace(/\s+(AS|ASA)$/i, "")
    .replace(/\s+(gårdsbryggeri|bryggeri|bryggerier|brygghus|brewing company|brewery)$/i, "")
    .trim();
};

// Unntak der det ikkje går an å lese ølnamnet ut av produktnamnet
const BEER_NAME = {
  21108902: "Well so could anyone DIPA (x Dankhouse)",
  19822702: "Christmas Edition",
  "Schous Juleøl": "Schous Juleøl",
  "Hausnesbrogg Og Eg - Eg Kjem Frå Kinsarvik (2026)": "Og eg - eg kjem frå Kinsarvik",
};

/** «Kinn Tomasmesse» + «Kinn Bryggeri AS» → «Tomasmesse». */
function beerName(b, brewery) {
  const special = BEER_NAME[b.vinmonopoletId] ?? BEER_NAME[b.name];
  if (special) return special;
  const words = b.name.split(/\s+/);
  const prefixes = [b.brewery, brewery, brewery.split("&")[0]]
    .filter(Boolean)
    .map((s) => s.toLowerCase().split(/\s+/));
  let cut = 0;
  for (const pre of prefixes) {
    let i = 0;
    while (i < pre.length && i < words.length - 1 && words[i].toLowerCase() === pre[i]) i++;
    cut = Math.max(cut, i);
  }
  return words.slice(cut).join(" ").replace(/\s*\(\d{4}\)$/, "");
}

const local = (iso) =>
  new Date(iso).toLocaleTimeString("nb-NO", { timeZone: "Europe/Oslo", hour: "2-digit", minute: "2-digit" });
const abvText = (v) => `${String(v).replace(".", ",")}%`;
const round4 = (x) => Math.round(x * 10000) / 10000;

const tasted = ev.beers
  .filter((b) => b.startedAt && b.status === "done")
  .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));

const beers = tasted.map((b, i) => {
  const brewery = shortBrewery(b);
  const beer = beerName(b, brewery);
  const scores = Object.fromEntries(ev.participants.map((p) => [p, typeof b.scores?.[p] === "number" ? b.scores[p] : null]));
  const given = Object.values(scores).filter((v) => v != null);
  const quotes = ev.quotes.filter((q) => q.beerId === b.id);
  return {
    order: i + 1,
    name: `${brewery} - ${beer} (${abvText(b.abv)})`,
    brewery,
    beer,
    abv: b.abv,
    source: b.source ?? null,
    style: b.style ?? null,
    time: local(b.startedAt),
    vinmonopoletId: b.vinmonopoletId ?? null,
    untappdUrl: b.untappdUrl ?? null,
    scores,
    average: given.length ? round4(given.reduce((a, c) => a + c, 0) / given.length) : null,
    comments: quotes.map((q) => (q.person ? `${q.text} – ${q.person}` : q.text)),
  };
});

const zero = () => Object.fromEntries(ev.participants.map((p) => [p, 0]));
const categories = {};
for (const c of CATEGORIES) {
  const counts = zero();
  for (const i of ev.incidents) if (i.type === c.id) counts[i.person] = (counts[i.person] ?? 0) + 1;
  categories[c.id] = { label: c.label, counts };
}
// Puls: sluttmålinga tel (same som det einaste talet i 2025). Alle rundane ligg i `pulseRounds`.
const rounds = [...(ev.pulse?.rounds ?? [])].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
if (rounds.length) {
  const counts = {};
  for (const r of rounds) Object.assign(counts, r.values);
  categories.pulse = { label: "Puls", counts };
}

const out = {
  year,
  date: new Date(tasted[0]?.startedAt ?? Date.now()).toLocaleDateString("sv-SE", { timeZone: "Europe/Oslo" }),
  source: `data/events/${year}.json`,
  participants: ev.participants,
  categories,
  beers,
  notes: ev.quotes.filter((q) => !q.beerId).map((q) => (q.person ? `${q.text} – ${q.person}` : q.text)),
  pulseRounds: rounds.map((r) => ({ label: r.label, time: local(r.at), values: r.values })),
};
await write(`data/history/${year}.json`, out);

const index = await read("data/history/index.json");
if (!index.years.includes(year)) index.years = [...index.years, year].sort((a, b) => a - b);
await write("data/history/index.json", index);

const people = await read("data/people.json");
const alias = new Map(people.flatMap((p) => [[p.name, p], ...p.aliases.map((a) => [a, p])]));
for (const name of ev.participants) {
  let p = alias.get(name);
  if (!p) people.push((p = { name, aliases: [], years: [] }));
  if (!p.years.includes(year)) p.years = [...p.years, year].sort((a, b) => a - b);
}
people.sort((a, b) => b.years.length - a.years.length || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
await write("data/people.json", people);

console.log(`data/history/${year}.json: ${beers.length} øl, ${ev.participants.length} deltakarar`);
for (const b of beers) console.log(`  ${String(b.order).padStart(2)}. ${b.time} ${b.name.padEnd(62)} ${b.average?.toFixed(2)}`);
