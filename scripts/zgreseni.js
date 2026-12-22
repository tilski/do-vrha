// Izpiše odgovore, ki jih igralci pišejo, a jih ni na seznamu (tabela zgreseni).
//   npm run zgreseni            vsi
//   npm run zgreseni -- 7       samo zadnjih 7 dni
//   npm run zgreseni -- --novi  samo še nepregledani (id večji od igra/baza/zgreseni-stanje.json)
//   npm run zgreseni -- --novi --oznaci   isto, nato zapiše zadnji id kot pregledan
//   npm run zgreseni -- --vprasanje <id>         besedilo, namig in vsi odgovori enega vprašanja iz baze
//   npm run zgreseni -- --dodaj <datoteka.json> [--suho]
//        za vprašanja, ki so SAMO V BAZI (nimajo datoteke, ker je repozitorij javen): vpiše odgovore in sopomenke.
//        { "<id>": { "dodaj": [ {"o":"Odgovor","s":["drug zapis"],"p":0.5} ], "sopomenke": { "Obstoječi odgovor": ["zapis"] } } }
//        p = ocenjen odstotek ljudi, 0,1–3. Vsak zapis preveri z iskalnikom igre; kar že obstaja, preskoči.
// Potrebuje SUPABASE_SERVICE_ROLE_KEY v .env (ali v okolju).
const fs = require('fs');
const path = require('path');
const beriEnv = require('./env');
const env = beriEnv();
const URL = (env.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
const KLJUC = env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL || !KLJUC) {
  console.error('V .env manjka EXPO_PUBLIC_SUPABASE_URL ali SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}
const args = process.argv.slice(2);
const novi = args.includes('--novi');
const oznaci = args.includes('--oznaci');
const dni = Number(args.find((a) => /^\d+$/.test(a))) || 0;
const stanjeF = path.join(__dirname, '..', 'igra/baza/zgreseni-stanje.json');
const zadnji = novi && fs.existsSync(stanjeF) ? JSON.parse(fs.readFileSync(stanjeF, 'utf8')).zadnji_id || 0 : 0;
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

const H = { apikey: KLJUC, ...(KLJUC.startsWith('sb_') ? {} : { Authorization: `Bearer ${KLJUC}` }), 'Content-Type': 'application/json' };
const enc = encodeURIComponent;
async function api(metoda, pot, telo, prefer = 'return=representation') {
  const r = await fetch(`${URL}/rest/v1/${pot}`, { method: metoda, headers: { ...H, Prefer: prefer }, body: telo ? JSON.stringify(telo) : undefined });
  if (!r.ok) throw new Error(`${metoda} ${pot.split('?')[0]}: ${r.status} ${await r.text()}`);
  const t = await r.text(); return t ? JSON.parse(t) : [];
}
// id vprašanja → datoteka, v kateri je; vprašanj brez datoteke npm run baza ne pozna in ne spreminja
const izDatotek = () => {
  const mapa = path.join(__dirname, '..', 'igra/baza/kategorije'), out = new Map();
  for (const f of fs.readdirSync(mapa).filter((x) => x.endsWith('.json'))) for (const q of JSON.parse(fs.readFileSync(path.join(mapa, f), 'utf8')).vprasanja) out.set(`${f.slice(0, -5)}-${q.id}`, f);
  return out;
};
const vprasanje = async (id) => (await api('GET', `vprasanja?select=id,vprasanje,namig,kategorija_id,odstrani&id=eq.${enc(id)}`))[0];
const odgovoriZa = (id) => api('GET', `odgovori?select=id,rang,odgovor,sopomenke,vir&vprasanje_id=eq.${enc(id)}&order=rang,id`);

async function pokazi(id) {
  const q = await vprasanje(id); if (!q) throw new Error(`Vprašanja ${id} ni.`);
  const o = await odgovoriZa(id), f = izDatotek().get(id);
  console.log(`${id} — ${q.vprasanje}\nNamig: ${q.namig}\n${f ? `Datoteka: igra/baza/kategorije/${f}` : 'SAMO V BAZI (dodajaj z --dodaj)'}\n${o.length} odgovorov:`);
  for (const x of o) console.log(`  ${x.odgovor}${x.sopomenke.length ? ' | ' + x.sopomenke.join(' | ') : ''}`);
}

async function dodaj(pot, suho) {
  const vhod = JSON.parse(fs.readFileSync(pot, 'utf8')), datoteke = izDatotek(), napake = []; let nO = 0, nS = 0;
  const { prep, match, norm: kljuc } = await import('../supabase/functions/igra/iskanje.mjs');
  for (const [id, v] of Object.entries(vhod)) {
    if (datoteke.has(id)) { napake.push(`${id}: ima datoteko ${datoteke.get(id)} – uredi njo in zaženi npm run baza`); continue; }
    const q = await vprasanje(id); if (!q) { napake.push(`${id}: vprašanja ni`); continue; }
    const obst = await odgovoriZa(id), sez = obst.map((x) => ({ o: x.odgovor, s: [...x.sopomenke] }));
    const najdi = (z) => { const c = { g: q.kategorija_id, strip: q.odstrani || [], ans: sez.map((x) => ({ ...x, s: [...x.s] })) }; prep(c); return match(c, z)?.canon; };
    const cist = (z) => String(z ?? '').replace(/\s+/g, ' ').trim(), velja = (z) => z && z.length <= 60 && kljuc(z).length >= 2;
    // zapis mora po vpisu voditi natanko k svojemu odgovoru, sicer ga ne dodamo
    const zapis = (cilj, z) => { const ze = najdi(z); if (ze) { if (ze !== cilj.o) napake.push(`${id}: »${z}« že pomeni »${ze}«`); return false; } cilj.s.push(z); if (najdi(z) === cilj.o) return true; cilj.s.pop(); napake.push(`${id}: »${z}« igra ne prepozna kot »${cilj.o}«`); return false; };
    const novi = [], sop = [];
    for (const x of Array.isArray(v?.dodaj) ? v.dodaj : []) {
      const o = cist(x?.o), p = Number(x?.p); if (!velja(o) || !(p > 0)) { napake.push(`${id}: neveljaven odgovor ${JSON.stringify(x).slice(0, 80)}`); continue; }
      const ze = najdi(o); if (ze) { napake.push(`${id}: »${o}« že obstaja kot »${ze}«`); continue; }
      const n = { o, s: [] }; sez.push(n); for (const s of Array.isArray(x.s) ? x.s : []) { const c = cist(s); if (velja(c)) zapis(n, c); }
      novi.push({ n, p });
    }
    for (const [ime, zapisi] of Object.entries(v?.sopomenke || {})) {
      const i = obst.findIndex((x) => x.odgovor === ime); if (i < 0) { napake.push(`${id}: odgovora »${ime}« ni (napiši ga natanko tako kot v --vprasanje)`); continue; }
      const nove = (Array.isArray(zapisi) ? zapisi : []).map(cist).filter((c) => velja(c) && zapis(sez[i], c)); if (nove.length) sop.push({ vrsta: obst[i], nove });
    }
    if (!suho) {
      let rang = Math.max(0, ...obst.map((x) => x.rang));
      if (novi.length) { // redkost najprej: odgovor brez nje bi igra ocenila kot neznan
        await api('POST', 'redkost?on_conflict=vprasanje_id,odgovor', novi.map(({ n, p }) => ({ vprasanje_id: id, odgovor: n.o, delez: Math.round(Math.min(3, Math.max(0.1, p)) * 100) / 10000, model: 'claude-dodano', posodobljeno: new Date().toISOString() })), 'resolution=merge-duplicates');
        await api('POST', 'odgovori', novi.map(({ n }) => ({ vprasanje_id: id, rang: ++rang, odgovor: n.o, sopomenke: n.s, vir: 'ai', potrjeno: true }))); }
      for (const { vrsta, nove } of sop) {
        await api('PATCH', `odgovori?id=eq.${vrsta.id}`, { sopomenke: [...vrsta.sopomenke, ...nove] });
        await api('POST', 'ai_sopomenke?on_conflict=vprasanje_id,odgovor,sopomenka', nove.map((z) => ({ vprasanje_id: id, odgovor: vrsta.odgovor, sopomenka: z })), 'resolution=ignore-duplicates'); } // da jih je mogoče umakniti z ai-odgovori --odstrani-sop
    }
    nO += novi.length; nS += sop.reduce((a, x) => a + x.nove.length, 0);
    for (const { n } of novi) console.log(`${id}: + ${[n.o, ...n.s].join(' | ')}`); for (const { vrsta, nove } of sop) console.log(`${id}: ≈ ${nove.join(', ')} → ${vrsta.odgovor}`);
  }
  console.log(`${suho ? 'SUHO, nič zapisano. ' : ''}Dodanih ${nO} odgovorov in ${nS} sopomenk.`);
  if (napake.length) console.log(`Preskočeno (${napake.length}):\n  ${napake.join('\n  ')}`);
}

(async () => {
  const po1 = (x) => args[args.indexOf(x) + 1];
  if (args.includes('--vprasanje')) return pokazi(po1('--vprasanje'));
  if (args.includes('--dodaj')) return dodaj(po1('--dodaj'), args.includes('--suho'));
  const vrstice = [];
  const od = (dni ? `&datum=gte.${new Date(Date.now() - dni * 864e5).toISOString().slice(0, 10)}` : '')
    + (novi ? `&id=gt.${zadnji}` : '');
  for (let i = 0; ; i += 1000) {
    const r = await fetch(`${URL}/rest/v1/zgreseni?select=id,vprasanje_id,vnos${od}&order=id`, {
      headers: { apikey: KLJUC, ...(KLJUC.startsWith('sb_') ? {} : { Authorization: `Bearer ${KLJUC}` }), Range: `${i}-${i + 999}` },
    });
    if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
    const kos = await r.json();
    vrstice.push(...kos);
    if (kos.length < 1000) break;
  }
  if (!vrstice.length) return console.log(novi ? `Ni novih zgrešenih odgovorov (po id ${zadnji}).` : 'Ni zgrešenih odgovorov.');
  const maxId = Math.max(...vrstice.map((v) => v.id));
  const po = {};
  for (const { vprasanje_id, vnos } of vrstice) {
    const k = norm(vnos);
    ((po[vprasanje_id] ??= {})[k] ??= { vnos, n: 0 }).n++;
  }
  const dat = izDatotek(), ime = new Map(), idji = Object.keys(po);
  for (let i = 0; i < idji.length; i += 100) for (const v of await api('GET', `vprasanja?select=id,vprasanje&id=in.(${enc(idji.slice(i, i + 100).map((x) => `"${x}"`).join(','))})`)) ime.set(v.id, v.vprasanje);
  for (const [vid, vnosi] of Object.entries(po).sort()) {
    const s = Object.values(vnosi).sort((a, b) => b.n - a.n);
    console.log(`\n${vid} — ${ime.get(vid) || '?'}  [${dat.has(vid) ? 'datoteka ' + dat.get(vid) : ime.has(vid) ? 'SAMO V BAZI' : 'vprašanja ni več'}]`);
    for (const { vnos, n } of s) console.log(`  ${String(n).padStart(3)} × ${vnos}`);
  }
  console.log(`\nSkupaj ${vrstice.length} zgrešenih vnosov (id ${vrstice[0].id}–${maxId}).`);
  if (oznaci) {
    fs.writeFileSync(stanjeF, JSON.stringify({ zadnji_id: maxId, pregledano: new Date().toISOString() }, null, 2) + '\n');
    console.log(`Označeno kot pregledano do id ${maxId}.`);
  }
})().catch((e) => {
  console.error('Ni uspelo:', e.message);
  process.exit(1);
});
