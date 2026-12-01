// Supabase Edge Function: Stripe sporoči, da je plačilo uspelo → skin vpišemo med igralčeve.
// Objava:    npx supabase functions deploy stripe-webhook --no-verify-jwt --project-ref <ref>
// V Stripe → Developers → Webhooks dodaj naslov https://<ref>.supabase.co/functions/v1/stripe-webhook
//   z dogodkoma checkout.session.completed in checkout.session.async_payment_succeeded,
//   nato: npx supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_… --project-ref <ref>
// Vsako sporočilo preverimo s podpisom (STRIPE_WEBHOOK_SECRET), zato ga nihče drug ne more ponarediti.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';

const SKRIVNOST = Deno.env.get('STRIPE_WEBHOOK_SECRET') || '';
const SKINI = ['nogometas', 'pilot', 'kuhar', 'pirat'];
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
function enako(a: string, b: string) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }

// Stripe-Signature: t=<čas>,v1=<hmac>[,v1=…]; hmac = HMAC-SHA256(skrivnost, "<čas>.<telo>")
async function preveriPodpis(telo: string, glava: string) {
  if (!SKRIVNOST) return false;
  const deli = glava.split(',').map((d) => d.split('='));
  const t = deli.find(([k]) => k === 't')?.[1];
  const podpisi = deli.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!t || !podpisi.length || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(SKRIVNOST), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const prav = hex(await crypto.subtle.sign('HMAC', k, enc.encode(`${t}.${telo}`)));
  return podpisi.some((p) => enako(p, prav));
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('samo POST', { status: 405 });
  const telo = await req.text();
  if (!(await preveriPodpis(telo, req.headers.get('stripe-signature') || ''))) return new Response('napačen podpis', { status: 400 });

  const d = JSON.parse(telo);
  if (d.type === 'checkout.session.completed' || d.type === 'checkout.session.async_payment_succeeded') {
    const s = d.data.object;
    const uid = s.metadata?.uid, skin = s.metadata?.skin;
    if (s.payment_status === 'paid' && uid && SKINI.includes(skin)) {
      const { error } = await db.from('skini_kupljeni').upsert({ uid, skin, vir: 'nakup', stripe_seja: s.id }, { onConflict: 'uid,skin', ignoreDuplicates: true });
      if (error) { console.log('vpis', error.message); return new Response('napaka baze', { status: 500 }); } // Stripe bo poskusil znova
    }
  }
  return new Response('ok');
});
