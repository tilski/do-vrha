// Ocena redkosti odgovorov (delež ljudi, ki bi dali posamezen odgovor) v tabeli redkost.
// Igra iz tega izračuna metre – vsak odgovor je vreden enako za vse igralce.
//
// Ocene piše Claude (nočna rutina) v dveh korakih:
//   npm run redkost -- --izvozi 50 naloga.json   zapiše do 50 vprašanj, ki imajo kak odgovor brez ocene,
//                                                 skupaj z navodili za ocenjevanje
//   npm run redkost -- --uvozi ocene.json         preveri ocene in jih shrani v Supabase
//   npm run redkost -- --izvozi-dan [DATUM] --dni 2 --v naloga.json
//                                                 vprašanja, ki jih igra pokaže na DATUM (privzeto jutri) in
//                                                 naslednje dni, a samo tista z odgovorom brez ocene (--vse: vsa)
//   npm run redkost -- --stanje                   koliko vprašanj je še brez ocene
//   npm run redkost -- --dodaj dodatni.json [--suho]
//                                                 doda manjkajoče pravilne (redke) odgovore z oceno:
//                                                 { "<id>": [ {"o":"Odgovor","s":["drug zapis"],"p":0.5}, … ] }
//                                                 (p = odstotek 0,1–3; največ 25 na vprašanje; obstoječi se preskočijo)
//
// Oblika ocene.json: { "<vprasanje_id>": [odstotek za 1. odgovor, za 2. odgovor, …], … }
//   v enakem vrstnem redu kot odgovori v naloga.json, odstotki kot števila (npr. 12.5 ali 0.3).
//
// Neobvezno z Gemini (potrebuje GEMINI_API_KEY; brezplačna raven dovoli le 20 klicev na dan na model):
//   npm run redkost -- --gemini [--najvec 20] [--hkrati 6] [--suho] [--vprasanje <id>] [--vse]
//
// Potrebuje SUPABASE_SERVICE_ROLE_KEY v .env in tabelo iz supabase/redkost.sql.
const fs = require('fs');
const beriEnv = require('./env');
const env = beriEnv();
const URL = (env.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
const KLJUC = env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL || !KLJUC) { console.error('V .env manjka EXPO_PUBLIC_SUPABASE_URL ali SUPABASE_SERVICE_ROLE_KEY.'); process.exit(1); }
const H = { apikey: KLJUC, ...(KLJUC.startsWith('sb_') ? {} : { Authorization: `Bearer ${KLJUC}` }), 'Content-Type': 'application/json' };
const spi = (ms) => new Promise((r) => setTimeout(r, ms));

const args = process.argv.slice(2);
const arg = (ime) => { const i = args.indexOf(ime); return i >= 0 ? args[i + 1] : undefined; };
const suho = args.includes('--suho');
const vse = args.includes('--vse');
const samo = arg('--vprasanje') || null;
const najvec = arg('--najvec') ? Number(arg('--najvec')) : Infinity;
const hkrati = Math.max(1, Number(arg('--hkrati') || 6));

async function beri(pot) {
  const out = [];
  for (let i = 0; ; i += 1000) {
    const r = await fetch(`${URL}/rest/v1/${pot}`, { headers: { ...H, Range: `${i}-${i + 999}` } });
    if (!r.ok) throw new Error(`GET ${pot.split('?')[0]}: ${r.status} ${await r.text()}`);
    const k = await r.json(); out.push(...k); if (k.length < 1000) return out;
  }
}
async function shrani(vrstice) {
  const r = await fetch(`${URL}/rest/v1/redkost?on_conflict=vprasanje_id,odgovor`, { method: 'POST', headers: { ...H, Prefer: 'resolution=merge-duplicates' }, body: JSON.stringify(vrstice) });
  if (!r.ok) throw new Error(`POST redkost: ${r.status} ${await r.text()}`);
}

const NAVODILA = `Si strokovnjak za javnomnenjske raziskave v Sloveniji. Ocenjuješ, kako pogosti so odgovori v hitri besedni igri.
Igra: naključni odrasli Slovenci (splet, mešano po starosti in regijah) dobijo vprašanje in imajo ~20 sekund, da napišejo EN odgovor – navadno prvega, ki jim pade na pamet.
Za vsak odgovor s seznama oceni, kolikšen odstotek igralcev bi napisal prav tega (sopomenke za poševnico štejejo kot isti odgovor).
Pravila:
- Misli na prvo asociacijo povprečnega človeka, ne na to, kar je "pravilno" ali znano strokovnjakom.
- Porazdelitev je zelo neenakomerna: najpogostejši odgovor ima pogosto 15–40 %, večina odgovorov na repu le 0,1–1 %.
- Vrstni red na seznamu je le groba ocena in je lahko napačen – oceni vsak odgovor sam.
- Vsota vseh odstotkov naj bo največ 100 (ostalo so odgovori, ki jih ni na seznamu).
- Uporabi decimalke za redke odgovore (npr. 0.3).`;

// odstotki (lahko z luknjami) → deleži 0–1: manjkajoče = najmanjša ocena, vsaj 0,1 %, vsota največ 95 %
function vDeleze(pct) {
  const ok = pct.filter((p) => typeof p === 'number' && p > 0);
  const min = Math.min(...ok);
  let v = pct.map((p) => Math.max(0.1, typeof p === 'number' && p > 0 ? p : min));
  const sum = v.reduce((a, b) => a + b, 0); if (sum > 95) v = v.map((p) => p * 95 / sum);
  return v.map((p) => Math.round(p * 100) / 10000);
}

async function podatki() {
  let vpr = await beri('vprasanja?select=id,vprasanje,namig&aktivno=eq.true&order=vrstni_red,id');
  if (samo) vpr = vpr.filter((v) => v.id === samo);
  const odg = await beri('odgovori?select=vprasanje_id,odgovor,sopomenke,rang&order=vprasanje_id,rang');
  const red = await beri('redkost?select=vprasanje_id,odgovor');
  const ocenjeno = new Set(red.map((r) => r.vprasanje_id + '\u0000' + r.odgovor));
  const poVpr = new Map(); for (const o of odg) { if (!poVpr.has(o.vprasanje_id)) poVpr.set(o.vprasanje_id, []); poVpr.get(o.vprasanje_id).push(o); }
  const manjka = (v) => poVpr.get(v.id).filter((o) => !ocenjeno.has(v.id + '\u0000' + o.odgovor)).length;
  const zaOceno = vpr.filter((v) => poVpr.has(v.id) && (samo || vse || manjka(v) > 0));
  // najprej vprašanja, ki so že delno ocenjena (novi odgovori), nato po vrstnem redu v igri
  zaOceno.sort((a, b) => (manjka(a) < poVpr.get(a.id).length ? 0 : 1) - (manjka(b) < poVpr.get(b.id).length ? 0 : 1));
  return { vpr, poVpr, zaOceno };
}

// ---------- Claude: izvoz naloge in uvoz ocen ----------
async function izvozi(n, pot) {
  const { zaOceno, poVpr } = await podatki();
  const naloga = {
    navodila: NAVODILA + `\nOddaj JSON objekt { "<id>": [odstotek za 1. odgovor, za 2. odgovor, …] } – za vsako vprašanje točno toliko števil, kot je odgovorov, v istem vrstnem redu. Celoten seznam vprašanja ocenjuj skupaj (relativno med odgovori).`,
    vprasanja: zaOceno.slice(0, n).map((v) => ({ id: v.id, vprasanje: v.vprasanje, namig: v.namig || null,
      odgovori: poVpr.get(v.id).map((o) => [o.odgovor, ...(o.sopomenke || [])].join(' / ')) })),
  };
  fs.writeFileSync(pot, JSON.stringify(naloga, null, 1));
  console.log(`Zapisano ${naloga.vprasanja.length} vprašanj v ${pot} (brez ocene jih je skupaj ${zaOceno.length}).`);
}

// Vprašanja, ki jih igra pokaže na dani dan – izbira je vzeta naravnost iz igra/src.html (pickDay), da se vedno ujema z igro.
function izbiraDneva() {
  const src = fs.readFileSync(require('path').join(__dirname, '..', 'igra/src.html'), 'utf8');
  const a = src.indexOf('function hash('), b = src.indexOf('const $=id=>');
  if (a < 0 || b < a) throw new Error('igra/src.html: ne najdem kode za izbiro vprašanj (hash … pickDay).');
  return new Function(src.slice(a, b) + '\nreturn pickDay;')();
}
const jutri = () => { const d = new Date(Date.now() + 864e5); return d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Ljubljana' }); };

async function izvoziDan(datum, dni, pot) {
  const pickDay = izbiraDneva();
  const vprVse = await beri('vprasanja?select=id,kategorija_id,slovenija&aktivno=eq.true&order=vrstni_red,id');
  const cats = vprVse.map((v) => ({ id: v.id, g: v.kategorija_id, s: v.slovenija ? 0 : 1 }));
  const ids = new Set(); const poDnevih = [];
  for (let i = 0; i < dni; i++) {
    const d = new Date(Date.parse(datum) + i * 864e5).toISOString().slice(0, 10);
    const dan = pickDay(d, cats).map((c) => c.id); poDnevih.push(`${d}: ${dan.join(', ')}`); dan.forEach((x) => ids.add(x));
  }
  const { zaOceno, poVpr, vpr } = await podatki();
  const izbor = (vse ? vpr.filter((v) => ids.has(v.id) && poVpr.has(v.id)) : zaOceno.filter((v) => ids.has(v.id)));
  const naloga = {
    navodila: NAVODILA + `\nOddaj JSON objekt { "<id>": [odstotek za 1. odgovor, za 2. odgovor, …] } – za vsako vprašanje točno toliko števil, kot je odgovorov, v istem vrstnem redu. Celoten seznam vprašanja ocenjuj skupaj (relativno med odgovori).`,
    vprasanja: izbor.map((v) => ({ id: v.id, vprasanje: v.vprasanje, namig: v.namig || null,
      odgovori: poVpr.get(v.id).map((o) => [o.odgovor, ...(o.sopomenke || [])].join(' / ')) })),
  };
  fs.writeFileSync(pot, JSON.stringify(naloga, null, 1));
  console.log(poDnevih.join('\n'));
  console.log(`Zapisano ${naloga.vprasanja.length} vprašanj brez (popolne) ocene v ${pot}${vse ? ' (--vse: tudi že ocenjena)' : ''}.`);
}

async function uvozi(pot) {
  const ocene = JSON.parse(fs.readFileSync(pot, 'utf8'));
  const { poVpr } = await podatki();
  let ok = 0; const napake = [];
  for (const [id, pct] of Object.entries(ocene)) {
    const o = poVpr.get(id);
    if (!o) { napake.push(`${id}: vprašanja ni`); continue; }
    if (!Array.isArray(pct) || pct.length !== o.length) { napake.push(`${id}: ${Array.isArray(pct) ? pct.length : 'ni seznam'} ocen, odgovorov je ${o.length}`); continue; }
    if (pct.filter((p) => typeof p === 'number' && p > 0).length < o.length * 0.9) { napake.push(`${id}: premalo veljavnih števil`); continue; }
    const d = vDeleze(pct);
    if (!suho) await shrani(o.map((x, j) => ({ vprasanje_id: id, odgovor: x.odgovor, delez: d[j], model: 'claude', posodobljeno: new Date().toISOString() })));
    ok++;
  }
  console.log(`Uvoženo: ${ok} vprašanj${suho ? ' (suho – nič shranjeno)' : ''}.`);
  if (napake.length) { console.log(`Zavrnjeno (${napake.length}):\n  ` + napake.join('\n  ')); process.exitCode = 1; }
}

// Enako kot norm() v igri – za preverjanje podvojenih odgovorov.
const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd')
  .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

// Podvojen je tudi odgovor, ki ima vse besede krajšega zapisa (Blejsko ~ Blejsko jezero, Rinka ~ Slap Rinka).
// Raje preskočimo kak pravi nov odgovor, kot da isti pojem podvojimo.
function podoben(k, kljuci) {
  if (kljuci.has(k)) return true;
  const a = k.split(' ');
  for (const x of kljuci) {
    const b = x.split(' ');
    const [kr, dl] = a.length <= b.length ? [a, b] : [b, a];
    if (kr.join(' ').length >= 4 && kr.every((w) => dl.includes(w))) return true;
  }
  return false;
}

// Dodani odgovori dobijo vir 'ai' in potrjeno=true: tako jih npm run baza ne pobriše (ohrani AI vrstice),
// igra pa jih obravnava kot običajne potrjene odgovore. Ocena gre takoj v redkost.
async function dodaj(pot) {
  const vhod = JSON.parse(fs.readFileSync(pot, 'utf8'));
  const { poVpr } = await podatki();
  let dodanih = 0; const preskoceni = [], napake = [];
  for (const [id, seznam] of Object.entries(vhod)) {
    const obst = poVpr.get(id);
    if (!obst) { napake.push(`${id}: vprašanja ni`); continue; }
    if (!Array.isArray(seznam)) { napake.push(`${id}: ni seznam`); continue; }
    const kljuci = new Set(obst.flatMap((o) => [o.odgovor, ...(o.sopomenke || [])].map(norm)));
    let rang = Math.max(0, ...obst.map((o) => o.rang || 0));
    const vrstice = [], ocene = [];
    for (const x of seznam.slice(0, 25)) {
      const o = String(x?.o ?? '').replace(/\s+/g, ' ').trim();
      const sop = (Array.isArray(x?.s) ? x.s : []).map((z) => String(z).trim()).filter((z) => z && z.length <= 60);
      const pct = Number(x?.p);
      if (!o || o.length > 60 || norm(o).length < 2 || !(pct > 0)) { napake.push(`${id}: neveljaven vnos ${JSON.stringify(x).slice(0, 80)}`); continue; }
      if ([o, ...sop].some((z) => podoben(norm(z), kljuci))) { preskoceni.push(`${id}: ${o}`); continue; }
      [o, ...sop].forEach((z) => kljuci.add(norm(z)));
      vrstice.push({ vprasanje_id: id, rang: ++rang, odgovor: o, sopomenke: sop.filter((z) => norm(z) !== norm(o)), vir: 'ai', potrjeno: true });
      ocene.push({ vprasanje_id: id, odgovor: o, delez: Math.round(Math.min(3, Math.max(0.1, pct)) * 100) / 10000, model: 'claude-dodano', posodobljeno: new Date().toISOString() });
    }
    if (!vrstice.length) continue;
    if (!suho) {
      const r = await fetch(`${URL}/rest/v1/odgovori`, { method: 'POST', headers: H, body: JSON.stringify(vrstice) });
      if (!r.ok) { napake.push(`${id}: POST odgovori ${r.status} ${(await r.text()).slice(0, 150)}`); continue; }
      await shrani(ocene);
    }
    dodanih += vrstice.length;
    console.log(`${id}: +${vrstice.length} (${vrstice.map((v) => v.odgovor).join(', ')})`);
  }
  console.log(`Dodanih odgovorov: ${dodanih}${suho ? ' (suho – nič shranjeno)' : ''}; preskočenih (že obstajajo): ${preskoceni.length}.`);
  if (napake.length) { console.log(`Napake (${napake.length}):\n  ` + napake.join('\n  ')); process.exitCode = 1; }
}

async function stanje() {
  const { vpr, zaOceno } = await podatki();
  console.log(`Brez (popolne) ocene: ${zaOceno.length} od ${vpr.length} aktivnih vprašanj.`);
}

// ---------- Gemini (neobvezno) ----------
const SHEMA = { type: 'OBJECT', properties: { ocene: { type: 'ARRAY', items: { type: 'OBJECT', properties: { st: { type: 'INTEGER' }, odstotek: { type: 'NUMBER' } }, required: ['st', 'odstotek'] } } }, required: ['ocene'] };
const nastavitve = (m) => (/^gemini-2\./.test(m) ? { temperature: 0, thinkingConfig: { thinkingBudget: 1024 } } : { thinkingConfig: { thinkingLevel: 'low' } });

async function oceniGemini(kljuc, modeli, vpr, odg) {
  const seznam = odg.map((o, i) => `${i + 1}. ${[o.odgovor, ...(o.sopomenke || [])].join(' / ')}`).join('\n');
  const poziv = `Vprašanje: ${vpr.vprasanje}${vpr.namig ? ` (namig: ${vpr.namig})` : ''}\n\nOdgovori:\n${seznam}\n\nVrni oceno odstotka za vsako številko 1–${odg.length}.`;
  let zadnja;
  for (let poskus = 0; poskus < 4; poskus++) {
    for (const model of modeli) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': kljuc }, signal: AbortSignal.timeout(60000),
          body: JSON.stringify({ systemInstruction: { parts: [{ text: NAVODILA }] }, contents: [{ role: 'user', parts: [{ text: poziv }] }],
            generationConfig: { responseMimeType: 'application/json', responseSchema: SHEMA, maxOutputTokens: 8192, ...nastavitve(model) } }),
        });
        if (!r.ok) { zadnja = new Error(`${model} ${r.status}: ${(await r.text()).slice(0, 200)}`); console.error(`  ↻ ${vpr.id}: ${model} ${r.status}`); continue; }
        const d = await r.json();
        const t = d?.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text || '').join('') || '';
        const ocene = JSON.parse(t).ocene;
        const pct = odg.map((_, i) => { const o = ocene.find((x) => x.st === i + 1); return o && o.odstotek > 0 ? o.odstotek : null; });
        if (pct.filter((p) => p != null).length < odg.length * 0.9) { zadnja = new Error(`${model}: manjka ocen`); continue; }
        return { model, delezi: vDeleze(pct) };
      } catch (e) { zadnja = e; }
    }
    await spi(20000 * (poskus + 1)); // omejitev na minuto – počakaj in poskusi znova
  }
  throw zadnja;
}

async function gemini() {
  const kljuc = env.GEMINI_API_KEY || process.env.GEMINI_API_KEY;
  if (!kljuc) throw new Error('V .env manjka GEMINI_API_KEY.');
  const modeli = (env.GEMINI_MODELI || 'gemini-2.5-flash,gemini-flash-latest,gemini-3.5-flash').split(',').map((m) => m.trim()).filter(Boolean);
  const { zaOceno, poVpr } = await podatki();
  const delo = zaOceno.slice(0, najvec);
  console.log(`Za oceno: ${delo.length} vprašanj${suho ? ' (suho – nič ne shranim)' : ''}`);
  let ok = 0, napak = 0, n = 0, naslednji = 0;
  async function obdelaj(v) {
    const o = poVpr.get(v.id);
    try {
      const { model, delezi } = await oceniGemini(kljuc, modeli, v, o);
      if (suho || samo) {
        console.log(`\n${v.vprasanje}  [${v.id}, ${model}]`);
        o.forEach((x, j) => console.log(`  ${String(j + 1).padStart(2)}. ${(delezi[j] * 100).toFixed(1).padStart(5)} %  ${x.odgovor}`));
      }
      if (!suho) await shrani(o.map((x, j) => ({ vprasanje_id: v.id, odgovor: x.odgovor, delez: delezi[j], model, posodobljeno: new Date().toISOString() })));
      ok++; n++; if (!suho && !samo) console.log(`${n}/${delo.length} ✓ ${v.id}`);
    } catch (e) { napak++; n++; console.log(`${n}/${delo.length} ✗ ${v.id}: ${e.message}`); }
  }
  async function delavec() { while (naslednji < delo.length) await obdelaj(delo[naslednji++]); }
  await Promise.all(Array.from({ length: Math.min(hkrati, delo.length) }, delavec));
  console.log(`\nKončano: ${ok} ocenjenih, ${napak} napak.`);
}

(async () => {
  if (args.includes('--izvozi')) {
    const i = args.indexOf('--izvozi'); const n = Number(args[i + 1]) || 50; const pot = args[i + 2] && !args[i + 2].startsWith('--') ? args[i + 2] : 'redkost-naloga.json';
    await izvozi(n, pot);
  } else if (args.includes('--izvozi-dan')) {
    const i = args.indexOf('--izvozi-dan'); const d = /^\d{4}-\d\d-\d\d$/.test(args[i + 1] || '') ? args[i + 1] : jutri();
    await izvoziDan(d, Number(arg('--dni') || 1), arg('--v') || 'redkost-naloga.json');
  } else if (args.includes('--uvozi')) await uvozi(arg('--uvozi'));
  else if (args.includes('--dodaj')) await dodaj(arg('--dodaj'));
  else if (args.includes('--gemini')) await gemini();
  else if (args.includes('--stanje')) await stanje();
  else { console.log('Uporaba: npm run redkost -- --izvozi 50 naloga.json | --uvozi ocene.json | --stanje | --gemini (glej začetek datoteke).'); }
})().catch((e) => { console.error(e.message); process.exit(1); });
