// Supabase Edge Function: dnevna igra (glej jedro.mjs).
// Objava: npx -y supabase@2.58.5 functions deploy igra --no-verify-jwt --project-ref <ref>
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { ustvariJedro, Napaka } from './jedro.mjs';

const IZVORI = ['https://dovrha.top', 'https://www.dovrha.top', 'https://tilski.github.io', 'https://do-vrha.local'];
const URL_ = Deno.env.get('SUPABASE_URL')!, SK = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const db = createClient(URL_, SK, { auth: { persistSession: false } });

// AI presoja ostane v funkciji preveri-odgovor; kliče jo samo ta funkcija (skupna skrivnost NOTRANJI_KLJUC).
async function presodiAI({ uid, vid, vnos }: { uid: string; vid: string; vnos: string }) {
  const r = await fetch(`${URL_}/functions/v1/preveri-odgovor`, {
    method: 'POST', signal: AbortSignal.timeout(12500),
    headers: { 'Content-Type': 'application/json', 'x-notranji': Deno.env.get('NOTRANJI_KLJUC') || '' },
    body: JSON.stringify({ uid, vprasanje_id: vid, vnos }),
  });
  return r.ok ? await r.json() : null;
}
const obdelaj = ustvariJedro({ db, presodiAI });

Deno.serve(async (req) => {
  const izvor = req.headers.get('origin') || '';
  const glave = { 'Content-Type': 'application/json', Vary: 'Origin', 'Access-Control-Allow-Origin': IZVORI.includes(izvor) ? izvor : IZVORI[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
  const odg = (t: unknown, status = 200) => new Response(JSON.stringify(t), { status, headers: glave });
  if (req.method === 'OPTIONS') return odg('ok');
  if (req.method !== 'POST') return odg({ napaka: 'samo POST' }, 405);
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const { data } = jwt ? await db.auth.getUser(jwt) : { data: null };
  if (!data?.user) return odg({ napaka: 'prijava' }, 401);
  try { return odg(await obdelaj(data.user.id, await req.json())); }
  catch (e) { if (e instanceof Napaka) return odg({ napaka: e.message }, e.status); console.error(e); return odg({ napaka: 'streznik' }, 500); }
});
