// Zaloga novih vprašanj: pisec → strojni pregled → neodvisni preverjevalec → razvojno okolje → (šele z ukazom) produkcija.
//   npm run zaloga -- --naloga              katera vprašanja že obstajajo in kaj manjka (za pisca)
//   npm run zaloga -- --preveri <paket>     strojni pregled .dev/zaloga/<paket>.json
//   npm run zaloga -- --potrdi <paket>      upošteva .dev/zaloga/<paket>.sodba.json → <paket>.potrjeno.json
//   npm run zaloga -- --stanje              pregled vseh paketov
//   npm run zaloga -- --produkcija [--zares] vpiše potrjena vprašanja v pravo bazo (brez --zares samo pokaže)
// Datoteke so v .dev/ (ni v gitu): repozitorij je javen, odgovori pa ne smejo biti.
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
import { prep, match, norm } from '../supabase/functions/igra/iskanje.mjs'; import { izracunajPodobna, ISTO, SORODNO } from '../supabase/functions/igra/izbor.mjs';
const K = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), Z = path.join(K, '.dev/zaloga'); fs.mkdirSync(Z, { recursive: true });
const beri = (f) => JSON.parse(fs.readFileSync(f, 'utf8')); const MIN = 40, MAX = 400;
export const potrjena = () => fs.readdirSync(Z).filter((f) => f.endsWith('.potrjeno.json')).sort().flatMap((f) => beri(path.join(Z, f)));
/** Potrjeno zalogo doda k podatkom {kategorije, vprasanja, odgovori, redkost} v obliki tabel. */
export function vTabele(vir, nova = potrjena()) {
  const ima = new Set(vir.vprasanja.map((v) => v.id)); let red = Math.max(0, ...vir.vprasanja.map((v) => v.vrstni_red)), id = Math.max(0, ...vir.odgovori.map((o) => o.id)); const out = { vprasanja: [], odgovori: [], redkost: [] }, zdaj = new Date().toISOString();
  for (const q of nova) { if (ima.has(q.id)) continue; ima.add(q.id);
    out.vprasanja.push({ id: q.id, kategorija_id: q.kategorija, vprasanje: q.vprasanje, namig: q.namig, slovenija: q.slovenija, odstrani: q.odstrani || [], vrstni_red: ++red, aktivno: true });
    const o = [...q.odgovori].sort((a, b) => b.p - a.p), vsota = o.reduce((a, x) => a + x.p, 0), f = vsota > 95 ? 95 / vsota : 1;
    o.forEach((x, i) => { out.odgovori.push({ id: ++id, vprasanje_id: q.id, rang: i + 1, odgovor: x.o, sopomenke: x.s || [], vir: 'rocno', potrjeno: true, dodano: zdaj }); out.redkost.push({ vprasanje_id: q.id, odgovor: x.o, delez: Math.max(0.001, Math.round(x.p * f * 100) / 10000), model: 'claude', posodobljeno: zdaj }); }); }
  return out;
}
const vir = () => beri(path.join(K, '.dev/vprasanja.json'));

export function preveri(paket, vsi, drugi = []) { // → [{id, napake, opozorila}]
  const ime = new Map(vsi.vprasanja.map((v) => [v.id, v.vprasanje])), kat = new Set(vsi.kategorije.map((k) => k.id)), odg = new Map(vsi.vprasanja.map((v) => [v.id, []]));
  for (const o of vsi.odgovori) odg.get(o.vprasanje_id)?.push(o.odgovor); for (const q of [...drugi, ...paket]) { if (!ime.has(q.id) || paket.includes(q)) odg.set(q.id, (q.odgovori || []).map((a) => a.o)); }
  const naslovi = new Map([...vsi.vprasanja.map((v) => [norm(v.vprasanje), v.id]), ...drugi.map((q) => [norm(q.vprasanje), q.id])]); const imeVse = new Map([...ime, ...[...drugi, ...paket].map((q) => [q.id, q.vprasanje])]);
  const pod = izracunajPodobna(odg), videni = new Set(drugi.map((q) => q.id));
  return paket.map((q) => { const n = [], w = []; const A = q.odgovori || [];
    if (!/^[a-z0-9-]{4,60}$/.test(q.id || '') || ime.has(q.id) || videni.has(q.id)) n.push('id ni veljaven ali že obstaja'); videni.add(q.id);
    if (!kat.has(q.kategorija)) n.push('kategorija ne obstaja: ' + q.kategorija); if (typeof q.slovenija !== 'boolean') n.push('slovenija mora biti true/false');
    if (!q.vprasanje || q.vprasanje.length > 70) n.push('vprašanje manjka ali je daljše od 70 znakov'); if (!q.namig || q.namig.length > 60) n.push('namig manjka ali je daljši od 60 znakov');
    if (naslovi.has(norm(q.vprasanje || ''))) n.push('isto besedilo kot ' + naslovi.get(norm(q.vprasanje))); naslovi.set(norm(q.vprasanje || ''), q.id);
    if (A.length < MIN || A.length > MAX) n.push(`odgovorov ${A.length} (potrebnih ${MIN}–${MAX})`);
    if (A.some((a) => !a.o || a.o.length > 60 || !(a.p > 0 && a.p <= 45) || (a.s && !Array.isArray(a.s)))) n.push('odgovor brez »o«, predolg ali p ni 0,1–45');
    const vs = A.reduce((s, a) => s + (a.p || 0), 0); if (vs < 60 || vs > 115) w.push(`vsota p je ${vs.toFixed(0)} (naj bo 80–100)`);
    const kl = new Map(); for (const a of A) for (const z of [a.o, ...(a.s || [])]) { const k = norm(z || ''); if (!k) n.push('zapis brez črk: ' + z); else if (kl.has(k) && kl.get(k) !== a.o) n.push(`»${z}« je pri »${kl.get(k)}« in »${a.o}«`); kl.set(k, a.o); }
    try { const c = { g: q.kategorija, strip: q.odstrani || [], ans: A.map((a) => ({ o: a.o, s: a.s || [] })) }; prep(c); for (const a of A) for (const z of [a.o, ...(a.s || [])]) { const m = match(c, z); if (!m || m.canon !== a.o) n.push(`igra »${z}« prepozna kot ${m ? m.canon : 'nič'} namesto ${a.o}`); } } catch (e) { n.push('iskanje: ' + e.message); }
    for (const p of pod) if ((p.a === q.id || p.b === q.id) && p.delez >= SORODNO) { const y = p.a === q.id ? p.b : p.a; (p.delez >= ISTO ? n : w).push(`${Math.round(p.delez * 100)} % istih odgovorov kot »${imeVse.get(y)}« (${y})`); }
    return { id: q.id, vprasanje: q.vprasanje, st: A.length, napake: [...new Set(n)].slice(0, 12), opozorila: w }; });
}
const drugiPaketi = (razen) => fs.readdirSync(Z).filter((f) => /^[a-z0-9-]+\.json$/.test(f) && f !== razen + '.json').flatMap((f) => { const p = f.replace('.json', '.potrjeno.json'); return beri(path.join(Z, fs.existsSync(path.join(Z, p)) ? p : f)); });
const izpis = (r) => { for (const x of r) if (x.napake.length || x.opozorila.length) console.log(`${x.napake.length ? '✕' : '!'} ${x.id} (${x.st}) ${x.vprasanje}\n${x.napake.map((n) => '    NAPAKA ' + n).join('\n')}${x.napake.length && x.opozorila.length ? '\n' : ''}${x.opozorila.map((n) => '    opozorilo ' + n).join('\n')}`); const s = r.filter((x) => x.napake.length).length; console.log(`${r.length - s} od ${r.length} vprašanj brez napak, skupaj ${r.reduce((a, x) => a + x.st, 0)} odgovorov`); return s; };

if (process.argv[1]?.endsWith('zaloga.mjs')) {
  const a = process.argv.slice(2), po = (x) => a[a.indexOf(x) + 1], v = vir();
  if (a.includes('--naloga')) { console.log('KATEGORIJE: ' + v.kategorije.map((k) => `${k.id} (${k.ime})`).join(', ')); console.log('\nOBSTOJEČA SLOVENSKA VPRAŠANJA:\n' + v.vprasanja.filter((x) => x.slovenija).map((x) => x.vprasanje).join(' | ')); const d = drugiPaketi(''); if (d.length) console.log('\nŽE V ZALOGI:\n' + d.map((q) => q.vprasanje).join(' | ')); if (a.includes('--svet')) console.log('\nOBSTOJEČA SVETOVNA:\n' + v.vprasanja.filter((x) => !x.slovenija).map((x) => x.vprasanje).join(' | ')); }
  else if (a.includes('--preveri')) { const p = po('--preveri'); process.exitCode = izpis(preveri(beri(path.join(Z, p + '.json')), v, drugiPaketi(p))) ? 1 : 0; }
  else if (a.includes('--potrdi')) { const p = po('--potrdi'), s = beri(path.join(Z, p + '.sodba.json')), out = [], ven = [];
    for (const q of beri(path.join(Z, p + '.json'))) { const j = s[q.id]; if (!j || j.ok !== true) { ven.push(`${q.id}: ${j ? j.razlog : 'ni sodbe'}`); continue; }
      const proc = new Set((j.odstrani || []).map(norm)); const nima = (j.odstrani || []).filter((x) => !q.odgovori.some((o) => norm(o.o) === norm(x))); if (nima.length) console.log(`! ${q.id}: ni odgovora ${nima.join(', ')}`);
      let o = q.odgovori.filter((x) => !proc.has(norm(x.o))); for (const [ime, sop] of Object.entries(j.odstrani_sopomenke || {})) { const x = o.find((y) => norm(y.o) === norm(ime)); if (x) x.s = (x.s || []).filter((z) => !sop.map(norm).includes(norm(z))); }
      for (const [ime, sop] of Object.entries(j.dodaj_sopomenke || {})) { const x = o.find((y) => norm(y.o) === norm(ime)); if (x) x.s = [...(x.s || []), ...sop]; } o = [...o, ...(j.dodaj || [])];
      out.push({ ...q, ...(j.vprasanje ? { vprasanje: j.vprasanje } : {}), ...(j.namig ? { namig: j.namig } : {}), odgovori: o }); }
    const r = preveri(out, v, drugiPaketi(p)); izpis(r); const slabi = new Set(r.filter((x) => x.napake.length).map((x) => x.id)); fs.writeFileSync(path.join(Z, p + '.potrjeno.json'), JSON.stringify(out.filter((q) => !slabi.has(q.id)), null, 1)); if (ven.length) console.log('Zavrnjena:\n  ' + ven.join('\n  ')); console.log(`Potrjenih ${out.length - slabi.size} → ${p}.potrjeno.json`); }
  else if (a.includes('--stanje')) { const p = potrjena(); console.log(`Potrjenih ${p.length} (${p.filter((q) => q.slovenija).length} slovenskih), odgovorov ${p.reduce((s, q) => s + q.odgovori.length, 0)}`); }
  else if (a.includes('--produkcija')) { const { createClient } = await import('@supabase/supabase-js'); const env = createRequire(import.meta.url)('./env.js')(); const t = vTabele(v); console.log(`Za vpis: ${t.vprasanja.length} vprašanj, ${t.odgovori.length} odgovorov`);
    if (a.includes('--zares')) { const db = createClient(env.EXPO_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } }); const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
      const { data: zg, error: zgN } = await db.from('dnevi').select('datum').limit(1); if (zgN || !zg.length) { console.error('Ustavljeno: tabela dnevi je prazna. Najprej npm run nacrt (zapiše zgodovino), sicer se stara vprašanja ponovijo.'); process.exit(1); }
      const obst = new Set(ok(await db.from('vprasanja').select('id').in('id', t.vprasanja.map((q) => q.id))).map((x) => x.id)); if (obst.size) console.log('že v bazi, preskočim:', obst.size); const max = ok(await db.from('vprasanja').select('vrstni_red').order('vrstni_red', { ascending: false }).limit(1))[0].vrstni_red; let n = 0;
      for (const q of t.vprasanja) { if (obst.has(q.id)) continue; q.vrstni_red = max + ++n; ok(await db.from('vprasanja').insert({ ...q, aktivno: false })); ok(await db.from('odgovori').insert(t.odgovori.filter((o) => o.vprasanje_id === q.id).map(({ id, ...o }) => o))); ok(await db.from('redkost').insert(t.redkost.filter((o) => o.vprasanje_id === q.id))); ok(await db.from('vprasanja').update({ aktivno: true }).eq('id', q.id)); }
      console.log('Vpisanih', n, '– zdaj zaženi npm run nacrt.'); } else console.log('Samo prikaz. Za vpis dodaj --zares (šele po objavi supabase/streznik-igra.sql).'); }
  else console.log('Glej navodila na vrhu scripts/zaloga.mjs');
}
