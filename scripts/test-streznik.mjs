// npm test – cela dnevna igra na lokalni bazi: pravila, čas, goljufanje, razpored. Produkcije se ne dotakne.
import { createClient } from '@supabase/supabase-js'; import { podatki, zazeni } from './dev.mjs'; import { SLUZBA } from './dev-baza.mjs';
import { danesLj } from '../supabase/functions/igra/jedro.mjs'; import { ISTO } from '../supabase/functions/igra/izbor.mjs'; import { gainFor, MODES } from '../supabase/functions/igra/tockovanje.mjs';
const V = 8799, vir = await podatki(false); const { pg, streznik, nacrt, presodi } = await zazeni({ vrata: V, vir, naslov: '127.0.0.1' });
let ok = 0, slabo = 0; const t = (ime, p, info = '') => { if (p) ok++; else { slabo++; console.log('  ✕', ime, info); } };
const D = danesLj(), dolg = Object.fromEntries((await pg.query('select vprasanje_id v, mesto from dnevi where datum=$1', [D])).rows.map((r) => [r.mesto - 1, r.v]));
const igralec = async () => { const sb = createClient(`http://127.0.0.1:${V}`, 'dev', { auth: { persistSession: false } }); const { data } = await sb.auth.signInAnonymously(); const uid = data.user.id;
  const f = async (dejanje, x = {}) => { const { data, error } = await sb.functions.invoke('igra', { body: { dejanje, datum: D, ...x } }); return error ? { napaka: (await error.context.json()).napaka } : data; };
  return { sb, uid, f }; };
const clovek = { tipke: 9, cas: 1500, prva: 900, dotik: false };
const odgovori = (m) => vir.odgovori.filter((o) => o.vprasanje_id === dolg[m]).sort((a, b) => a.rang - b.rang);
const premakni = (uid, m, sek) => pg.query(`update zacetki set zacetek = zacetek - make_interval(secs => $3) where uid=$1 and vprasanje_id=$2`, [uid, dolg[m], sek]);

// --- razpored
const vsi = (await pg.query('select datum::text d, vprasanje_id v from dnevi order by datum, mesto')).rows, prih = vsi.filter((x) => x.d > D), kdaj = new Map(vsi.map((x) => [x.v, x.d]));
t('21 dni po 8 vprašanj', prih.length === 160, prih.length); t('nobeno prihodnje se ne ponovi', prih.every((x) => vsi.filter((y) => y.v === x.v).length === 1));
const pod = (await pg.query('select a,b,delez from podobna where delez >= $1', [ISTO])).rows; const krsitve = pod.filter((p) => kdaj.has(p.a) && kdaj.has(p.b) && (kdaj.get(p.a) > D || kdaj.get(p.b) > D)); t('nobeno prihodnje ni skoraj enako kakemu drugemu', !krsitve.length, JSON.stringify(krsitve.slice(0, 3)));
for (const d of new Set(prih.map((x) => x.d))) { const q = prih.filter((x) => x.d === d).map((x) => vir.vprasanja.find((v) => v.id === x.v)); t('različne kategorije ' + d, new Set(q.map((x) => x.kategorija_id)).size === 8); }
await pg.query("insert into dnevi values ('2030-01-01',1,$1)", [dolg[0]]).then(() => t('baza zavrne ponovitev', false), () => t('', true));

t('zgodovina ne vsebuje nove zaloge', vsi.filter((x) => x.d <= D).every((x) => vir.stara.has(x.v)));

// --- dostop
const a = await igralec(), b = await igralec();
for (const tab of ['odgovori', 'redkost', 'vprasanja', 'dnevi', 'podobna', 'signali', 'zacetki']) { const { data } = await a.sb.from(tab).select('*').limit(3); t(`${tab} ni berljiva`, !data?.length, JSON.stringify(data)); }
t('igre ni mogoče vpisati', !!(await a.sb.from('igre').insert({ datum: D, uid: a.uid, vm: 300 })).error);
for (const [f, p] of [['zapisi_odgovor', { p_uid: a.uid, p_datum: D, p_vpr: dolg[0], p_odg: null, p_pod: { vm: 400 } }], ['zacni_vprasanje_za', { p_uid: a.uid, p_datum: D, p_vpr: dolg[0] }], ['stej_odgovor', { p_uid: a.uid, p_datum: D, p_vpr: dolg[0], p_odg: 'x' }], ['zacni_vprasanje', { p_datum: D, p_vpr: dolg[0] }]]) t(`rpc ${f} zaprt`, !!(await a.sb.rpc(f, p)).error);

// --- potek
t('odgovor brez odprtega vprašanja', (await a.f('odgovor', { mesto: 0, vnos: 'x y' })).napaka === 'ni_odprto');
const q0 = await a.f('vprasanje', { mesto: 0 }); t('vprašanje pride', q0.id === dolg[0] && q0.t && q0.preteklo < 1500, JSON.stringify(q0)); t('brez odgovorov v paketu', Object.keys(q0).sort().join() === 'h,id,mesto,preteklo,s,t');
t('naprej ni mogoče pogledati', (await a.f('vprasanje', { mesto: 1 })).napaka === 'vrstni_red'); t('napačen datum', (await a.f('stanje', { datum: '2026-01-01' })).napaka === 'nov_dan'); t('napačno mesto', (await a.f('vprasanje', { mesto: 99 })).napaka === 'mesto');
t('prezgodnji iztek ne preskoči', (await a.f('iztek', { mesto: 0 })).stanje === 'tece'); t('nesmisel zavrnjen', (await a.f('odgovor', { mesto: 0, vnos: 'qqxxzzw blabla' })).stanje === 'zavrnjeno'); t('prazen vnos', (await a.f('odgovor', { mesto: 0, vnos: '!!' })).stanje === 'zavrnjeno');
const o0 = odgovori(0)[3].odgovor; const dva = await Promise.all([a.f('odgovor', { mesto: 0, vnos: o0, signali: clovek }), a.f('odgovor', { mesto: 0, vnos: odgovori(0)[8].odgovor, signali: clovek })]);
t('dvojna oddaja zapiše samo enega', dva[0].rezultat?.ans && dva[0].rezultat.ans === dva[1].rezultat.ans && dva[0].vm === dva[1].vm, JSON.stringify(dva));
const r0 = dva[0].rezultat; t('metri = redkost × hitrost', r0.vm === Math.round(gainFor(r0.share) * r0.hitrost) && r0.hitrost === 1.2, JSON.stringify(r0));
t('ponovna oddaja ne spremeni', (await a.f('odgovor', { mesto: 0, vnos: 'karkoli' })).rezultat.vm === r0.vm);
await a.f('vprasanje', { mesto: 1 }); await premakni(a.uid, 1, 29); const poc = await a.f('odgovor', { mesto: 1, vnos: odgovori(1)[1].odgovor, signali: clovek }); t('počasen ne izgubi', poc.rezultat.hitrost >= 1 && poc.rezultat.hitrost < 1.03 && poc.rezultat.vm >= poc.rezultat.osnova, JSON.stringify(poc));
await a.f('vprasanje', { mesto: 2 }); await premakni(a.uid, 2, 40); t('po izteku je megla', (await a.f('odgovor', { mesto: 2, vnos: odgovori(2)[0].odgovor, signali: clovek })).rezultat.vm === 0);
// tipkarska napaka → predlog → potrditev
await a.f('vprasanje', { mesto: 3 }); const d3 = odgovori(3).find((o) => /^[a-zčšž]{8,}$/i.test(o.odgovor)); if (d3) { const n = d3.odgovor.slice(0, 4) + (d3.odgovor[4] === 'b' ? 'm' : 'b') + d3.odgovor.slice(5); /* ne q: ta zveni kot k in je sprejet takoj */ const p = await a.f('odgovor', { mesto: 3, vnos: n, signali: clovek }); t('predlog', p.stanje === 'predlog', n + JSON.stringify(p)); if (p.stanje === 'predlog') t('potrjen predlog', (await a.f('odgovor', { mesto: 3, vnos: n, potrdi: true, signali: clovek })).rezultat?.ans === p.predlog); }
{ const s = await a.f('stanje'); if (s.i === 3) await a.f('odgovor', { mesto: 3, vnos: odgovori(3)[0].odgovor, signali: clovek }); }
// AI sprejme nov odgovor
presodi(async ({ vid, vnos }) => { await pg.query("insert into odgovori (vprasanje_id,rang,odgovor,vir,potrjeno) values ($1,9999,$2,'ai',false)", [vid, vnos]); return { stanje: 'sprejeto', odgovor: vnos }; });
await a.f('vprasanje', { mesto: 4 }); t('AI odgovor velja', (await a.f('odgovor', { mesto: 4, vnos: 'Zzkrneki Novega', brezPredloga: true, signali: clovek })).rezultat?.ans === 'Zzkrneki Novega');
presodi(async () => { throw new Error('test: AI ne dela'); });
// drugi igralec ne vidi tekoče igre, dokler sam ne konča
t('tuje današnje igre skrite', (await b.sb.from('igre').select('uid,odgovori').eq('datum', D)).data.length === 0);
for (let m = 5; m < 8; m++) { await a.f('vprasanje', { mesto: m }); await premakni(a.uid, m, 31); await a.f('iztek', { mesto: m }); }
const s = await a.f('stanje'); t('igra končana', s.koncano && s.i === 8 && s.res.length === 8); t('vsota', s.vm === s.res.reduce((x, r) => x + r.vm, 0)); t('človek ni označen', !s.sumljivo);
// bot: brez tipkanja (vrine besedilo) – konča, a ga na lestvici ni
for (let m = 0; m < 8; m++) { await b.f('vprasanje', { mesto: m }); const r = await b.f('odgovor', { mesto: m, vnos: odgovori(m).at(-1).odgovor, signali: { tipke: 0, cas: 0, dotik: false } }); if (r.stanje !== 'sprejeto') console.log('bot', m, r); }
const sb = await b.f('stanje'); t('bot označen', sb.koncano && sb.sumljivo); t('največ 2 helikopterja', sb.res.filter((r) => r.mode === 'heli').length <= 2); t('človek bota ne vidi', !(await a.sb.from('igre').select('uid').eq('datum', D)).data.some((x) => x.uid === b.uid));
const c = await igralec(); await c.f('vprasanje', { mesto: 0 }); await c.f('odgovor', { mesto: 0, vnos: o0, signali: { ...clovek, avto: true } }); t('skripta označena takoj', (await pg.query('select sumljivo from igre where uid=$1', [c.uid])).rows[0].sumljivo);
const e = await igralec(); for (let m = 0; m < 4; m++) { await e.f('vprasanje', { mesto: m }); await e.f('odgovor', { mesto: m, vnos: odgovori(m)[2].odgovor, signali: { tipke: 0, cas: 0, dotik: true } }); } t('telefon s predlogi tipkovnice ni označen', !(await pg.query('select sumljivo from igre where uid=$1', [e.uid])).rows[0].sumljivo);
t('kratek odgovor človeka', MODES.length === 7); t('področja za aplikacijo', (await a.sb.rpc('danasnja_podrocja')).data.length === 8);
console.log(`${slabo ? '✕' : '✓'} ${ok} v redu, ${slabo} napak · zaloga ${JSON.stringify(nacrt.zaloga)}`); streznik.closeAllConnections(); streznik.close(); await pg.close(); process.exit(slabo ? 1 : 0);
