// Razpored vprašanj vnaprej (tabela dnevi). Vprašanje je na vrsti samo enkrat, skoraj enaka se izključijo.
//   npm run nacrt -- --suho          pokaže, kaj bi naredil
//   npm run nacrt -- --dni 21        izračuna podobna vprašanja, zapiše zgodovino in dopolni razpored za 21 dni
//   npm run nacrt -- --zaloga        samo pove, koliko vprašanj je še na voljo
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { izberiDan, izracunajPodobna, ISTO } from '../supabase/functions/igra/izbor.mjs';
import { danesLj } from '../supabase/functions/igra/jedro.mjs';
import { pickDay, ZACETEK } from './stara-izbira.mjs';

export const plus = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
async function vse(q) { const out = []; for (let od = 0; ; od += 1000) { const d = ok(await q().range(od, od + 999)); out.push(...d); if (d.length < 1000) return out; } }

export async function nacrtuj(db, { dni = 21, suho = false, samoZaloga = false, brezTabele = false, od = danesLj(), stara = null } = {}) {
  const [v, odg, dnevi] = await Promise.all([
    vse(() => db.from('vprasanja').select('id,kategorija_id,vprasanje,slovenija').eq('aktivno', true).order('vrstni_red').order('id')),
    vse(() => db.from('odgovori').select('id,vprasanje_id,odgovor').order('id')),
    brezTabele ? [] : vse(() => db.from('dnevi').select('datum,mesto,vprasanje_id').order('datum').order('mesto'))]);
  const cats = v.map((x) => ({ id: x.id, g: x.kategorija_id, s: x.slovenija ? 0 : 1, t: x.vprasanje }));
  const ime = new Map(cats.map((c) => [c.id, c.t]));
  const poId = new Map(cats.map((c) => [c.id, []])); for (const o of odg) poId.get(o.vprasanje_id)?.push(o.odgovor);
  const podobna = izracunajPodobna(poId);
  const uporabljena = new Map(dnevi.map((d) => [d.vprasanje_id, d.datum])), imaDan = new Set(dnevi.map((d) => d.datum)), novi = [];
  // zgodovina do vključno danes: točno to, kar so igralci videli (samo ob prvem zagonu). Stara izbira je odvisna od celotnega seznama,
  // zato šteje samo vprašanja, ki so takrat obstajala (stara = množica id-jev; v produkciji nova zaloga pride šele po tem zapisu).
  const takrat = stara ? cats.filter((c) => stara.has(c.id)) : cats;
  for (let d = ZACETEK; d <= danesLj(); d = plus(d, 1)) if (!dnevi.length) { imaDan.add(d); pickDay(d, takrat).forEach((c, i) => { novi.push({ datum: d, mesto: i + 1, vprasanje_id: c.id }); uporabljena.set(c.id, d); }); }
  const nacrt = []; let zmanjka = null;
  for (let i = 0; i < (samoZaloga ? 0 : dni); i++) {
    const d = plus(od, i); if (imaDan.has(d)) continue;
    const ids = izberiDan(d, cats, uporabljena, podobna); if (ids.length < 8) { zmanjka = d; break; }
    ids.forEach((id, j) => { novi.push({ datum: d, mesto: j + 1, vprasanje_id: id }); uporabljena.set(id, d); }); nacrt.push([d, ids]);
  }
  const blokirana = new Set(); for (const p of podobna) if (p.delez >= ISTO) { if (uporabljena.has(p.a)) blokirana.add(p.b); if (uporabljena.has(p.b)) blokirana.add(p.a); }
  const prosta = cats.filter((c) => !uporabljena.has(c.id) && !blokirana.has(c.id));
  const zaloga = { slovenskih: prosta.filter((c) => !c.s).length, svetovnih: prosta.filter((c) => c.s).length };
  if (!suho && !samoZaloga) {
    for (let i = 0; i < podobna.length; i += 500) ok(await db.from('podobna').upsert(podobna.slice(i, i + 500)));
    for (let i = 0; i < novi.length; i += 400) ok(await db.from('dnevi').insert(novi.slice(i, i + 400)));
  }
  return { nacrt, zaloga, podobnih: podobna.length, zmanjka, ime, zapisanih: novi.length, slo: new Set(cats.filter((c) => !c.s).map((c) => c.id)) };
}

if (process.argv[1]?.endsWith('nacrt.mjs')) {
  const env = createRequire(import.meta.url)('./env.js')(); const a = process.argv, ima = (x) => a.includes(x);
  const db = createClient(env.EXPO_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const brezTabele = !!(await db.from('dnevi').select('datum').limit(1)).error; if (brezTabele && !ima('--suho')) { console.error('Tabele dnevi še ni – najprej zaženi supabase/streznik-igra.sql (ali dodaj --suho).'); process.exit(1); }
  const r = await nacrtuj(db, { dni: ima('--dni') ? +a[a.indexOf('--dni') + 1] : 21, suho: ima('--suho'), samoZaloga: ima('--zaloga'), brezTabele });
  for (const [d, ids] of r.nacrt) console.log(`${d}  (SLO ${ids.filter((i) => r.slo.has(i)).length})  ${ids.map((i) => r.ime.get(i)).join(' · ')}`);
  console.log(`Podobnih parov: ${r.podobnih} · zaloga po tem: ${r.zaloga.slovenskih} slovenskih, ${r.zaloga.svetovnih} svetovnih${r.zmanjka ? ' · ZMANJKA ' + r.zmanjka : ''}${ima('--suho') ? ' · nič zapisano' : ''}`);
}
