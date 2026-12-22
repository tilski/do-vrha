// Testni igralci za Kepo (samo razvojno okolje): pridružijo se sobi in odgovarjajo kot povprečen človek.
import { createClient } from '@supabase/supabase-js';
const IMENA = ['Bot Jaka', 'Bot Maja', 'Bot Luka', 'Bot Nika', 'Bot Rok', 'Bot Ana', 'Bot Tine'];
const spi = (ms) => new Promise((r) => setTimeout(r, ms));
export async function dodajBota({ url, koda, pg, hitrost = 1 }) {
  const sb = createClient(url, 'dev', { auth: { persistSession: false } }); const uid = (await sb.auth.signInAnonymously()).data.user.id;
  let vstopil = false; for (const ime of IMENA) { const { error } = await sb.rpc('kepa_pridruzi', { p_koda: koda, p_ime: ime }); if (!error) { vstopil = true; break; } if (!/ime_zasedeno/.test(error.message)) throw new Error(error.message); }
  if (!vstopil) throw new Error('polna');
  (async () => { let v = 0, s = null, plan = null, mirno = 0;
    for (;;) { await spi(400); const { data, error } = await sb.rpc('kepa_stanje', { p_koda: koda, p_v: v }); if (error) return; // sobe ni več
      if (data.stanje) { s = data; v = data.v; }
      const drugi = s.igralci.some((i) => i.uid !== uid && i.tu && !i.ime.startsWith('Bot ')); mirno = s.stanje === 'igra' || drugi ? 0 : mirno + 1; if (mirno > 150) { await sb.rpc('kepa_odidi', { p_koda: koda }); return; }
      if (s.stanje !== 'igra' || s.na_vrsti !== uid) { plan = null; continue; }
      const kljuc = `${s.runda}/${s.uporabljeni.length}`; if (plan?.kljuc !== kljuc) plan = { kljuc, ob: Date.now() + (s.cez_ms || 0) + (1500 + Math.random() * 6500) / hitrost };
      if (Date.now() < plan.ob) continue;
      const o = (await pg.query('select o.odgovor from odgovori o join kepa_sobe s on s.vprasanje_id = o.vprasanje_id where s.koda = $1 and o.odgovor <> all (s.uporabljeni) order by o.rang limit 60', [koda])).rows;
      if (o.length) await sb.functions.invoke('kepa', { body: { koda, runda: s.runda, vnos: o[Math.floor(Math.random() ** 2 * o.length)].odgovor, brezPredloga: true } }); plan.ob = Date.now() + 1500; }
  })().catch((e) => console.error('bot', e.message));
}
