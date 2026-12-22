// npm run test:kepa – pravila Kepe na lokalni bazi: sobe, skriti čas, podaje, srca, izpad, konec, goljufanje.
import { createClient } from '@supabase/supabase-js'; import { podatki, zazeni } from './dev.mjs'; import { danesLj } from '../supabase/functions/igra/jedro.mjs'; import { tockeFor } from '../supabase/functions/kepa/jedro.mjs';
const V = 8798, vir = await podatki(false); const { pg, streznik } = await zazeni({ vrata: V, vir, naslov: '127.0.0.1' });
let ok = 0, slabo = 0; const t = (ime, p, info = '') => { if (p) ok++; else { slabo++; console.log('  ✕', ime, typeof info === 'string' ? info : JSON.stringify(info)); } };
const igralec = async (ime) => { const sb = createClient(`http://127.0.0.1:${V}`, 'dev', { auth: { persistSession: false } }); const uid = (await sb.auth.signInAnonymously()).data.user.id;
  const rpc = async (f, p) => { const { data, error } = await sb.rpc(f, p); return error ? { napaka: error.message } : data; };
  return { ime, sb, uid, rpc, stanje: (k, v = 0) => rpc('kepa_stanje', { p_koda: k, p_v: v }), odg: async (koda, runda, vnos, x = {}) => { const { data, error } = await sb.functions.invoke('kepa', { body: { koda, runda, vnos, ...x } }); return error ? { napaka: (await error.context.json()).napaka } : data; } }; };
const soba = async (k) => (await pg.query('select * from kepa_sobe where koda=$1', [k])).rows[0];
const odprto = (k) => pg.query("update kepa_sobe set pok_ob = clock_timestamp() + interval '20 seconds', zacne_ob = clock_timestamp() - interval '1 second' where koda=$1", [k]);
const poci = (k) => pg.query("update kepa_sobe set zacne_ob = clock_timestamp() - interval '9 seconds', pok_ob = clock_timestamp() - interval '1 second' where koda=$1", [k]);
const ostane = async (k) => Number((await pg.query('select extract(epoch from pok_ob - clock_timestamp()) s from kepa_sobe where koda=$1', [k])).rows[0].s);
const prosti = async (k) => { const s = await soba(k); return vir.odgovori.filter((o) => o.vprasanje_id === s.vprasanje_id && !s.uporabljeni.includes(o.odgovor)).sort((a, b) => a.rang - b.rang); };
const [a, b, c, d] = await Promise.all(['Ana', 'Bor', 'Cene', 'Dora'].map(igralec)); const vsi = { [a.uid]: a, [b.uid]: b, [c.uid]: c, [d.uid]: d };

// --- soba
for (const [ime, n] of [['A', 'ime'], ['<b>x', 'ime'], ['Predolgo ime za igro', 'ime'], ['pizda', 'ime_nedovoljeno']]) t('ime ' + ime, (await a.rpc('kepa_ustvari', { p_ime: ime })).napaka === n);
const k = await a.rpc('kepa_ustvari', { p_ime: 'Ana' }); t('koda', /^[A-Z]{4}$/.test(k), k);
t('sam ne more začeti', (await a.rpc('kepa_zacni', { p_koda: k })).napaka === 'premalo'); t('sobe ni', (await b.rpc('kepa_pridruzi', { p_koda: 'QQQQ', p_ime: 'Bor' })).napaka === 'ni_sobe');
t('tujec ne vidi sobe', (await b.stanje(k)).napaka === 'nisi_v_sobi'); t('enako ime', (await b.rpc('kepa_pridruzi', { p_koda: k, p_ime: 'ana' })).napaka === 'ime_zasedeno');
t('pridruži z malimi črkami', (await b.rpc('kepa_pridruzi', { p_koda: ' ' + k.toLowerCase(), p_ime: 'Bor' })) === k); await c.rpc('kepa_pridruzi', { p_koda: k, p_ime: 'Cene' });
t('začne samo gostitelj', (await b.rpc('kepa_zacni', { p_koda: k })).napaka === 'ni_gostitelj');
const polna = await a.rpc('kepa_ustvari', { p_ime: 'Ana' }); const gneca = await Promise.all(Array.from({ length: 9 }, (_, i) => igralec('G' + i))); const v = []; for (const g of gneca) v.push(await g.rpc('kepa_pridruzi', { p_koda: polna, p_ime: 'Gost ' + g.ime })); t('največ 8', v.filter((x) => x === polna).length === 7 && v.at(-1).napaka === 'polna', v);

// --- začetek
await a.rpc('kepa_zacni', { p_koda: k }); let s = await a.stanje(k), r = await soba(k);
t('igra teče, 3 srca', s.stanje === 'igra' && s.igralci.every((i) => i.srca === 3) && s.igralci.length === 3, s); t('vprašanje pride', !!s.vprasanje.t && s.cez_ms > 3500 && s.cez_ms <= 5000, s.cez_ms);
t('skritega časa ni v odgovoru', !JSON.stringify(s).includes('pok_ob') && !Object.keys(s).some((x) => /pok|zacne/.test(x))); const cas = (r.pok_ob - r.zacne_ob) / 1000; t('skriti čas 10–30 s', cas >= 10 && cas <= 30, cas);
t('nespremenjeno stanje je kratko', JSON.stringify(Object.keys(await a.stanje(k, s.v))) === '["v"]'); t('med igro ni vstopa', (await d.rpc('kepa_pridruzi', { p_koda: k, p_ime: 'Dora' })).napaka === 'ze_tece');
const D = danesLj(); t('nova zaloga še ni v Kepi', vir.stara.has(r.vprasanje_id)); const dn = (await pg.query('select min(datum)::text a, bool_or(datum >= $2) p from dnevi where vprasanje_id=$1', [r.vprasanje_id, D])).rows[0]; t('vprašanje je iz preteklih dni', dn.a < D && !dn.p, dn);
for (const tab of ['kepa_sobe', 'kepa_igralci']) t(tab + ' ni berljiva', !(await a.sb.from(tab).select('*')).data?.length);
for (const [f, p] of [['kepa_odgovor', { p_uid: a.uid, p_koda: k, p_runda: 1, p_odg: 'x', p_tocke: 100, p_delez: 0 }], ['kepa_izpad', { p_koda: k, p_uid: b.uid }], ['kepa_naslednji', { p_koda: k, p_uid: b.uid }]]) t(f + ' zaprta', !!(await a.rpc(f, p)).napaka);

// --- podaje
let P = await prosti(k), on = vsi[r.na_vrsti]; t('pred začetkom ne velja', (await on.odg(k, 1, P[0].odgovor)).stanje === 'prezgodaj'); await odprto(k);
const drug = Object.values(vsi).find((x) => x !== on && x !== d); t('kdor ni na vrsti, ne more', (await drug.odg(k, 1, P[0].odgovor)).stanje === 'prepozno'); t('nesmisel', (await on.odg(k, 1, 'qqxxzzw blabla')).stanje === 'zavrnjeno'); t('stara runda', (await on.odg(k, 0, P[0].odgovor)).stanje === 'prepozno');
let o = await on.odg(k, 1, P[0].odgovor); t('podano', o.stanje === 'sprejeto', o); s = await a.stanje(k); const red = s.igralci.map((i) => i.uid); t('poda naslednjemu v krogu', s.na_vrsti === red[(red.indexOf(on.uid) + 1) % 3]); t('odgovor viden vsem', s.uporabljeni[0] === P[0].odgovor && s.dogodki.at(-1).tip === 'podaja');
let pre = await ostane(k); t('čas se podeduje', pre > 17 && pre < 20, pre); on = vsi[s.na_vrsti]; t('ponovljen ne velja', (await on.odg(k, 1, P[0].odgovor)).stanje === 'uporabljen');
await pg.query("update kepa_sobe set pok_ob = clock_timestamp() + interval '2 seconds' where koda=$1", [k]); await on.odg(k, 1, P[1].odgovor); pre = await ostane(k); t('ob podaji vsaj 8 s', pre > 7.4 && pre <= 8, pre);
{ const shrani = (await soba(k)).uporabljeni; for (const [n, od, do_] of [[9, 5.4, 6], [40, 2.4, 3]]) { await pg.query("update kepa_sobe set uporabljeni = (select array_agg('x' || g) from generate_series(1,$2::int) g), pok_ob = clock_timestamp() + interval '1 second' where koda=$1", [k, n - 1]); s = await a.stanje(k); await vsi[(await soba(k)).na_vrsti].odg(k, 1, P[10].odgovor); pre = await ostane(k); t(`po ${n}. podaji manj časa`, pre > od && pre <= do_, pre); } await pg.query('update kepa_sobe set uporabljeni=$2 where koda=$1', [k, shrani]); }
s = await a.stanje(k); on = vsi[s.na_vrsti]; const dvojna = await Promise.all([on.odg(k, 1, P[2].odgovor), on.odg(k, 1, P[3].odgovor)]); t('dvojna oddaja šteje enkrat', dvojna.filter((x) => x.stanje === 'sprejeto').length === 1, dvojna);
// --- dodatno srce
s = await a.stanje(k); on = vsi[s.na_vrsti]; await pg.query('update kepa_igralci set metr=99, srca=2 where koda=$1 and uid=$2', [k, on.uid]); o = await on.odg(k, 1, (await prosti(k))[0].odgovor); s = await a.stanje(k); let i = s.igralci.find((x) => x.uid === on.uid); t('poln merilnik da srce', i.srca === 3 && i.metr < 30 && s.dogodki.at(-1).srce, i);
t('redkejši da več', tockeFor(0.007) > tockeFor(0.03) && tockeFor(0.03) > tockeFor(0.1));
// --- pok
const zrtev = s.na_vrsti, prejV = r.vprasanje_id; await poci(k); const pp = await Promise.all([a, b, c].map((x) => x.stanje(k))); s = await a.stanje(k); r = await soba(k); t('hkratni klici = en pok', s.dogodki.filter((x) => x.tip === 'pok').length === 1 && s.igralci.find((x) => x.uid === zrtev).srca === 2, pp.length); t('novo vprašanje', s.runda === 2 && r.vprasanje_id !== prejV && !s.uporabljeni.length); t('začne naslednji', s.na_vrsti === red[(red.indexOf(zrtev) + 1) % 3]);
// odgovor tik po poku (pot po omrežju) še velja, pozen ne
await odprto(k); await pg.query("update kepa_sobe set pok_ob = clock_timestamp() - interval '150 milliseconds' where koda=$1", [k]); on = vsi[s.na_vrsti]; o = await on.odg(k, 2, (await prosti(k))[0].odgovor); t('0,15 s zamude velja', o.stanje === 'sprejeto', o); s = await a.stanje(k); on = vsi[s.na_vrsti]; P = await prosti(k); await poci(k); t('po poku prepozno', (await on.odg(k, 2, P[0].odgovor)).stanje === 'prepozno');
// --- približen zapis
let naj = null; for (let n = 0; n < 12 && !naj; n++) { await odprto(k); s = await a.stanje(k); const x = (await prosti(k)).find((y) => /^[a-zčšž]{8,}$/i.test(y.odgovor)); if (!x) { await pg.query('update kepa_igralci set srca=3 where koda=$1', [k]); await poci(k); continue; } const zap = x.odgovor.slice(0, 4) + (x.odgovor[4] === 'b' ? 'm' : 'b') + x.odgovor.slice(5); on = vsi[s.na_vrsti]; o = await on.odg(k, s.runda, zap); t('približen zapis velja takoj ali je že bil', ['sprejeto', 'uporabljen'].includes(o.stanje), o); if (o.stanje === 'sprejeto') naj = o; else await poci(k); } t('približen zapis', !!naj);
// --- odhod in izpad
await odprto(k); s = await a.stanje(k); const gost = a, prej = s.igralci.length; await gost.rpc('kepa_odidi', { p_koda: k }); s = await b.stanje(k); t('odhod: igra teče naprej', s.stanje === 'igra' && s.igralci.length === prej - 1 && s.gostitelj !== a.uid && s.na_vrsti !== a.uid, s); await pg.query('update kepa_igralci set srca=1 where koda=$1', [k]); await poci(k); s = await b.stanje(k); t('zadnji zmaga', s.stanje === 'konec' && s.zmagovalec && s.igralci.find((x) => x.uid === s.zmagovalec).mesto_konec === 1 && s.igralci.find((x) => x.uid !== s.zmagovalec).mesto_konec === 2 && !s.vprasanje, s);
// --- še enkrat, z novim igralcem
await d.rpc('kepa_pridruzi', { p_koda: k, p_ime: 'Dora' }); await vsi[s.gostitelj].rpc('kepa_zacni', { p_koda: k }); s = await b.stanje(k); t('nova igra v isti sobi', s.stanje === 'igra' && s.runda === 1 && s.igralci.length === 3 && s.igralci.every((x) => x.srca === 3 && x.mesto_konec === null), s);
// odsoten igralec ne zadržuje
await odprto(k); const od = s.na_vrsti, tu = [b, c, d].find((x) => x.uid !== od); await pg.query("update kepa_igralci set viden = now() - interval '40 seconds' where koda=$1 and uid=$2", [k, od]); s = await tu.stanje(k); t('odsoten izpade takoj', s.igralci.find((x) => x.uid === od).srca === 0 && s.stanje === 'igra' && s.na_vrsti !== od, s);
// vsa vprašanja že bila → začne znova
await pg.query('update kepa_sobe set bila = (select array_agg(id) from vprasanja) where koda=$1', [k]); await poci(k); s = await tu.stanje(k); t('ko vprašanj zmanjka, začne znova', s.stanje === 'konec' || !!s.vprasanje, s);
// vsi odidejo → soba izgine
for (const x of [b, c, d]) await x.rpc('kepa_odidi', { p_koda: k }); t('prazna soba se izbriše', !(await soba(k)));
const bazen = (await pg.query('select count(distinct d.vprasanje_id)::int n from dnevi d where d.datum < $1 and (select count(*) from odgovori o where o.vprasanje_id=d.vprasanje_id) >= 40', [D])).rows[0].n;
console.log(`${slabo ? '✕' : '✓'} Kepa: ${ok} v redu, ${slabo} napak · na voljo ${bazen} vprašanj`); streznik.closeAllConnections(); streznik.close(); await pg.close(); process.exit(slabo ? 1 : 0);
