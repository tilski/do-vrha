// Supabase Edge Function: začne nakup skina – ustvari Stripe Checkout sejo in vrne naslov plačilne strani.
// Objava:    npx supabase functions deploy kupi-skin --no-verify-jwt --project-ref <ref>
// Skrivnost: npx supabase secrets set STRIPE_SECRET_KEY=sk_test_… --project-ref <ref>
//   (sk_test_ = testni način, plačuje se z lažnimi karticami; za prava plačila sk_live_)
// Prijavo preverimo sami (getUser), zato --no-verify-jwt. Skin vpiše v bazo šele stripe-webhook, ko je plačilo potrjeno.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const IZVORI = ['https://dovrha.top', 'https://www.dovrha.top', 'https://tilski.github.io', 'http://localhost:8765', 'http://127.0.0.1:8765'];
// plačljivi skini (Smučar se odklene na vrhu, Klasik je zastonj)
const SKINI: Record<string, string> = { nogometas: 'Nogometaš', pilot: 'Pilot', kuhar: 'Kuhar', pirat: 'Pirat' };
const CENA = 50; // v centih – Stripe ne sprejme plačil pod 0,50 €
const KLJUC = Deno.env.get('STRIPE_SECRET_KEY') || '';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

function odgovor(req: Request, telo: unknown, status = 200) {
  const izvor = req.headers.get('origin') || '';
  return new Response(JSON.stringify(telo), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': IZVORI.includes(izvor) ? izvor : IZVORI[0],
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      Vary: 'Origin',
    },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return odgovor(req, 'ok');
  if (req.method !== 'POST') return odgovor(req, { napaka: 'samo POST' }, 405);
  if (!KLJUC) return odgovor(req, { napaka: 'Nakupi še niso vklopljeni.' }, 503);

  // 1) samo igralec, prijavljen z Googlom – anonimni profil se izgubi z brskalnikom, z njim pa tudi nakup
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: u } = jwt ? await db.auth.getUser(jwt) : { data: null };
  const user = u?.user;
  if (!user) return odgovor(req, { napaka: 'Nisi prijavljen/a.' }, 401);
  if (user.is_anonymous) return odgovor(req, { napaka: 'Za nakup se prijavi z Googlom.' }, 403);

  // 2) kateri skin in kam nazaj po plačilu (samo na naše strani)
  let telo: { skin?: string; nazaj?: string };
  try { telo = await req.json(); } catch { return odgovor(req, { napaka: 'Napačna zahteva.' }, 400); }
  const skin = String(telo.skin || '');
  if (!SKINI[skin]) return odgovor(req, { napaka: 'Tega lika ni mogoče kupiti.' }, 400);
  const nazaj = String(telo.nazaj || '');
  const osnova = IZVORI.some((i) => nazaj === i || nazaj.startsWith(i + '/')) ? nazaj : IZVORI[0] + '/';

  const { data: ze } = await db.from('skini_kupljeni').select('skin').eq('uid', user.id).eq('skin', skin).maybeSingle();
  if (ze) return odgovor(req, { napaka: 'Ta lik že imaš.' }, 409);

  // 3) Stripe Checkout seja
  const f = new URLSearchParams({
    mode: 'payment',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'eur',
    'line_items[0][price_data][unit_amount]': String(CENA),
    'line_items[0][price_data][product_data][name]': `Lik »${SKINI[skin]}« – Do vrha`,
    client_reference_id: user.id,
    'metadata[uid]': user.id,
    'metadata[skin]': skin,
    'payment_intent_data[metadata][uid]': user.id,
    'payment_intent_data[metadata][skin]': skin,
    success_url: `${osnova}?nakup=ok&skin=${skin}`,
    cancel_url: `${osnova}?nakup=preklic`,
    locale: 'auto',
  });
  if (user.email) f.set('customer_email', user.email);
  const r = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${KLJUC}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: f,
  });
  const s = await r.json();
  if (!r.ok || !s.url) { console.log('stripe', s?.error?.message); return odgovor(req, { napaka: 'Plačila ni bilo mogoče začeti. Poskusi znova.' }, 502); }
  return odgovor(req, { url: s.url });
});
