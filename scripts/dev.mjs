// Razvojno okolje: npm run dev  →  http://localhost:8765  (in naslov za telefon v istem omrežju)
// Igra teče na lokalni bazi z vprašanji iz .dev/vprasanja.json (posnetek produkcije, samo branje). V produkcijo ne piše nič.
//   npm run dev -- --osvezi   znova prenese vprašanja    ·   --ai  neznane odgovore preveri pravi Gemini (porablja isto dnevno kvoto)
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { ustvariBazo, ustvariApi, SLUZBA } from './dev-baza.mjs'; import { nacrtuj } from './nacrt.mjs';
import { vTabele } from './zaloga.mjs';
import { ustvariKepo } from '../supabase/functions/kepa/jedro.mjs'; import { dodajBota } from './kepa-boti.mjs';
import { ustvariJedro, Napaka, danesLj } from '../supabase/functions/igra/jedro.mjs'; import { izberiDan } from '../supabase/functions/igra/izbor.mjs';
import { ocistiVnos, presodi, vprasajAI } from '../supabase/functions/preveri-odgovor/logika.mjs';
const require = createRequire(import.meta.url), K = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { sestavi } = require('./zgradi-igro.js');

// posnetek produkcije + potrjena nova vprašanja iz .dev/zaloga
export async function podatki(osvezi) { const d = await posnetek(osvezi), n = vTabele(d); return { stara: new Set(d.vprasanja.map((x) => x.id)), kategorije: d.kategorije, vprasanja: [...d.vprasanja, ...n.vprasanja], odgovori: [...d.odgovori, ...n.odgovori], redkost: [...d.redkost, ...n.redkost] }; }
async function posnetek(osvezi) {
  const f = path.join(K, '.dev/vprasanja.json'); if (!osvezi && fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
  console.log('Prenašam vprašanja (enkrat) …'); const env = require('./env.js')(), H = { apikey: env.SUPABASE_SERVICE_ROLE_KEY };
  if (!H.apikey.startsWith('sb_')) H.Authorization = 'Bearer ' + H.apikey;
  const vse = async (p) => { const o = []; for (let i = 0; ; i += 1000) { const r = await fetch(`${env.EXPO_PUBLIC_SUPABASE_URL}/rest/v1/${p}`, { headers: { ...H, Range: `${i}-${i + 999}` } }); if (!r.ok) throw new Error(await r.text()); const d = await r.json(); o.push(...d); if (d.length < 1000) return o; } };
  const [kategorije, vprasanja, odgovori, redkost] = await Promise.all([vse('kategorije?select=*&order=id'), vse('vprasanja?select=*&order=id'), vse('odgovori?select=*&order=id'), vse('redkost?select=*&order=vprasanje_id,odgovor')]);
  const d = { kategorije, vprasanja, odgovori, redkost }; fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(d)); return d;
}

export async function zazeni({ vrata = 8765, vir, ai = false, naslov = '0.0.0.0', nacrt = {} } = {}) {
  const { stara, ...tabele } = vir; const pg = await ustvariBazo(tabele); const db = createClient(`http://127.0.0.1:${vrata}`, SLUZBA, { auth: { persistSession: false } });
  const presodiAI = async ({ uid, vid, vnos }) => { if (!ai) return null; const env = require('./env.js')(), t0 = Date.now(), c = ocistiVnos(vnos); if (!c) return null;
    const v = vir.vprasanja.find((x) => x.id === vid), odg = (await pg.query('select odgovor, sopomenke from odgovori where vprasanje_id=$1 order by rang', [vid])).rows;
    try { const r = await vprasajAI({ kljuc: env.GEMINI_API_KEY, modeli: ['gemini-3.5-flash-lite', 'gemini-3.6-flash'], vpr: v, odgovori: odg, vnos: c.vnos, rokMs: 10500 }), p = presodi(r.ai, odg, c.vnos);
      await pg.query('select ai_zapisi($1,$2,$3,$4,$5,$6,$7)', [vid, c.kljuc, p.stanje, p.odgovor, p.vrsta, p.sopomenka, p.razlog]); return p; } finally { await pg.query('select ai_premor($1,$2,$3)', [uid, vid, Date.now() - t0]); } };
  let jedro = ustvariJedro({ db, presodiAI });
  const igra = async (telo, v) => { if (!v.uid) return [401, { napaka: 'prijava' }]; try { return [200, await jedro(v.uid, telo)]; } catch (e) { if (e instanceof Napaka) return [e.status, { napaka: e.message }]; console.error(e); return [500, { napaka: 'streznik' }]; } };
  const jedroKepe = ustvariKepo({ db });
  const kepa = async (telo, v) => { if (!v.uid) return [401, { napaka: 'prijava' }]; try { return [200, await jedroKepe(v.uid, telo)]; } catch (e) { if (e instanceof Napaka) return [e.status, { napaka: e.message }]; console.error(e); return [500, { napaka: 'streznik' }]; } };
  const dev = async (telo, v) => { const d = danesLj();
    if (telo.kaj === 'kepa_pok') { await pg.query("update kepa_sobe set pok_ob = clock_timestamp() - interval '1 second' where koda=$1 and runda=$2 and stanje='igra'", [telo.koda, telo.runda]); return [200, { ok: true }]; }
    if (telo.kaj === 'kepa_srca') { await pg.query('update kepa_igralci set srca=$2 where koda=$1 and srca>0', [telo.koda, telo.srca]); await pg.query('update kepa_sobe set verzija=verzija+1 where koda=$1', [telo.koda]); return [200, { ok: true }]; } // krajša igra za test
    if (telo.kaj === 'bot') { await dodajBota({ url: `http://127.0.0.1:${vrata}`, koda: telo.koda, pg }); return [200, { ok: true }]; }
    if (telo.kaj === 'znova' || telo.kaj === 'nova') { await pg.query('delete from igre where uid=$1 and datum=$2', [v.uid, d]); await pg.query('delete from zacetki where uid=$1 and datum=$2', [v.uid, d]); await pg.query('delete from signali where uid=$1', [v.uid]); }
    if (telo.kaj === 'nova') { await pg.query('delete from igre where datum=$1', [d]); await pg.query('delete from dnevi where datum>=$1', [d]);
      const u = (await pg.query('select vprasanje_id v, datum::text d from dnevi')).rows, p = (await pg.query('select a,b,delez from podobna')).rows;
      const ids = izberiDan(d, vir.vprasanja.filter((x) => x.aktivno).map((x) => ({ id: x.id, g: x.kategorija_id, s: x.slovenija ? 0 : 1 })), new Map(u.map((x) => [x.v, x.d])), p, String(Math.random()));
      for (const [i, id] of ids.entries()) await pg.query('insert into dnevi values ($1,$2,$3)', [d, i + 1, id]); jedro = ustvariJedro({ db, presodiAI }); }
    return [200, { ok: true }]; };
  const api = ustvariApi(pg, { funkcije: { igra, kepa, dev } });
  const TIP = { png: 'image/png', ico: 'image/x-icon', html: 'text/html; charset=utf-8', txt: 'text/plain' };
  const VRSTICA = `<div style="position:fixed;left:6px;top:36%;z-index:99;opacity:.75;display:grid;gap:6px;font:700 11px system-ui" id="devv"><b style="background:#f2c230;padding:4px 8px;border-radius:8px">DEV</b><button data-k="znova" title="Izbriši mojo današnjo igro">↻ Znova</button><button data-k="nova" title="Druga naključna vprašanja">🎲 Nova</button><select id="devr" title="Naslednji sprejeti odgovor se pokaže s tem rangom (samo videz)" style="font:inherit;width:74px"><option value="">rang …</option><option value="polz">🐌 polž</option><option value="poh">🚶 pohodnik</option><option value="plan">🥾 planinec</option><option value="tek">🏃 tekač</option><option value="alp">🧗 alpinist</option><option value="koz">🐐 kozorog</option><option value="heli">🚁 heli</option></select></div><script>{let zamik=0;const f0=window.fetch;window.fetch=async(u,o)=>{const r=await f0(u,o);if(!String(u&&u.url||u).endsWith("/functions/v1/igra"))return r;const d=await r.clone().json().catch(()=>null);if(!d||d.stanje!=="sprejeto"||!d.rezultat)return r;const R=d.rezultat.ans&&document.getElementById("devr").value,V=R&&{polz:[24,.25],poh:[55,.13],plan:[80,.08],tek:[110,.045],alp:[150,.02],koz:[205,.01],heli:[260,.003]}[R];if(V){zamik+=V[0]-d.rezultat.vm;Object.assign(d.rezultat,{mode:R,vm:V[0],osnova:Math.round(V[0]/1.2),hitrost:1.2,share:V[1]});}d.vm+=zamik;return new Response(JSON.stringify(d),{status:200,headers:{"content-type":"application/json"}})}}document.getElementById('devv').onclick=async e=>{const k=e.target.dataset.k;if(!k)return;const s=JSON.parse(localStorage.getItem(Object.keys(localStorage).find(x=>x.endsWith('auth-token')))||'{}');await fetch('/functions/v1/dev',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+s.access_token},body:JSON.stringify({kaj:k})});Object.keys(localStorage).filter(x=>/^dovrha2-/.test(x)).forEach(x=>localStorage.removeItem(x));location.reload()}</script>`;
  const streznik = http.createServer(async (req, res) => { try { if (await api(req, res)) return;
    const p = new URL(req.url, 'http://x').pathname;
    if (p === '/' || p === '/index.html') { res.writeHead(200, { 'content-type': TIP.html, 'cache-control': 'no-store' }); return res.end(sestavi('{url:location.origin,key:"dev"}').replace(/<script async src="https:\/\/pagead2[^>]*><\/script>/, '').replace('</body>', () => VRSTICA + '</body>')); }
    if (p === '/kepa.html') { res.writeHead(200, { 'content-type': TIP.html, 'cache-control': 'no-store' }); return res.end(sestavi('{url:location.origin,key:"dev"}', 'kepa-src.html').replace('/*DEV*/false', () => 'true')); }
    const f = p === '/zasebnost.html' ? path.join(K, 'docs/zasebnost.html') : path.join(K, 'igra', path.basename(p));
    if (!TIP[f.split('.').pop()] || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': TIP[f.split('.').pop()] }); res.end(fs.readFileSync(f)); } catch (e) { console.error(e); if (!res.headersSent) res.writeHead(500); res.end(); } });
  await new Promise((r, x) => { streznik.once('error', x); streznik.listen(vrata, naslov, r); });
  const n = await nacrtuj(db, { stara, ...nacrt }); return { pg, db, streznik, nacrt: n, presodi: (f) => { jedro = ustvariJedro({ db, presodiAI: f }); } };
}

if (process.argv[1]?.endsWith('dev.mjs')) {
  const r = await zazeni({ vir: await podatki(process.argv.includes('--osvezi')), ai: process.argv.includes('--ai') });
  const ip = Object.values(os.networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal)?.address;
  console.log(`\n  Do vrha – razvojno okolje (produkcije se ne dotakne)\n  Računalnik: http://localhost:8765\n  Telefon:    http://${ip || '<ip>'}:8765  (isti wifi)\n  Zaloga vprašanj po 21 dneh: ${r.nacrt.zaloga.slovenskih} slovenskih, ${r.nacrt.zaloga.svetovnih} svetovnih\n  Ustavi s Ctrl+C\n`);
}
