// Lokalna nadomestna Supabase: pravi Postgres (PGlite) s shemo iz supabase/*.sql + majhen REST/Auth/Functions vmesnik.
// Samo za razvoj in teste. Produkcije se ne dotakne.
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs'; import path from 'node:path'; import { randomUUID } from 'node:crypto'; import { fileURLToPath } from 'node:url';
const KOREN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SQL = ['shema', 'ai-preverjanje', 'podrobnosti', 'redkost', 'profili-skupine', 'vzdevki', 'cas-vprasanj', 'skini', 'streznik-igra', 'kepa'];
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const Q = (s) => { if (!/^[a-z_][a-z0-9_]*$/i.test(s)) throw new Error('ime: ' + s); return `"${s}"`; };
export const SLUZBA = 'dev-service';

export async function ustvariBazo(vir) { // vir: {kategorije, vprasanja, odgovori, redkost}
  const pg = new PGlite();
  await pg.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth; create table auth.users (id uuid primary key, email text, geslo text, is_anonymous boolean default true, created_at timestamptz default now());
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
    grant usage on schema auth, public to anon, authenticated, service_role; grant execute on function auth.uid() to public;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;`);
  for (const f of SQL) { try { await pg.exec(fs.readFileSync(path.join(KOREN, 'supabase', f + '.sql'), 'utf8')); } catch (e) { throw new Error(`${f}.sql: ${e.message}`); } }
  for (const [t, vr] of Object.entries(vir)) for (let i = 0; i < vr.length; i += 5000) await pg.query(`insert into ${Q(t)} (${Object.keys(vr[0]).map(Q)}) ${t === 'odgovori' ? 'overriding system value ' : ''}select ${Object.keys(vr[0]).map(Q)} from jsonb_populate_recordset(null::${Q(t)}, $1::jsonb)`, [JSON.stringify(vr.slice(i, i + 5000))]);
  await pg.exec(`select setval(pg_get_serial_sequence('odgovori','id'), (select coalesce(max(id),1) from odgovori)); analyze;`);
  return pg;
}

const OP = { eq: '=', neq: '<>', gt: '>', gte: '>=', lt: '<', lte: '<=' };
export function ustvariApi(pg, { funkcije = {} } = {}) {
  const znani = new Set();
  const vloga = (h) => { const t = (h.authorization || '').replace(/^Bearer\s+/i, ''); if (t === SLUZBA) return { r: 'service_role', uid: '' };
    try { const p = JSON.parse(Buffer.from(t.split('.')[1], 'base64url')); if (p.sub) return { r: 'authenticated', uid: p.sub }; } catch {} return { r: 'anon', uid: '' }; };
  const kot = (v, f) => pg.transaction(async (tx) => { await tx.query("select set_config('request.uid',$1,true)", [v.uid]); await tx.exec(`set local role ${v.r}`); return f(tx); });
  const seja = (u) => { const exp = Math.floor(Date.now() / 1000) + 86400 * 30; const user = { id: u.id, email: u.email || '', is_anonymous: u.is_anonymous, aud: 'authenticated', role: 'authenticated', identities: [], app_metadata: {}, user_metadata: {}, created_at: u.created_at };
    return { access_token: `${b64({ alg: 'none' })}.${b64({ sub: u.id, exp, role: 'authenticated' })}.dev`, token_type: 'bearer', expires_in: 86400 * 30, expires_at: exp, refresh_token: u.id, user }; };
  async function auth(pot, m, q, telo, v) {
    const U = async (w, p) => (await pg.query(`select * from auth.users where ${w}`, p)).rows[0];
    if (pot === 'signup') return [200, seja((await pg.query('insert into auth.users (id,email,geslo,is_anonymous) values ($1,$2,$3,$4) returning *', [randomUUID(), telo.email || null, telo.password || null, !telo.email])).rows[0])];
    if (pot === 'token') { const u = q.get('grant_type') === 'password' ? await U('email=$1 and geslo=$2', [telo.email, telo.password]) : await U('id=$1', [telo.refresh_token]); return u ? [200, seja(u)] : [400, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials' }]; }
    if (pot === 'user') { if (m === 'PUT') await pg.query('update auth.users set email=coalesce($2,email), geslo=coalesce($3,geslo), is_anonymous=false where id=$1', [v.uid, telo.email || null, telo.password || null]); const u = v.uid && await U('id=$1', [v.uid]); return u ? [200, seja(u).user] : [401, { msg: 'ni seje' }]; }
    if (pot === 'settings') return [200, { mailer_autoconfirm: true, external: { anonymous_users: true } }];
    return [204, null];
  }
  async function rest(pot, m, q, telo, h, v) {
    const par = [], $ = (x) => `$${par.push(x)}`;
    if (pot.startsWith('rpc/')) { const f = pot.slice(4), a = Object.entries(telo || {});
      const info = (await pg.query("select p.proretset, t.typtype, t.typname from pg_proc p join pg_type t on t.oid=p.prorettype where p.proname=$1 and p.pronamespace='public'::regnamespace", [f])).rows[0]; if (!info) return [404, { message: 'ni funkcije ' + f }];
      const r = await kot(v, (tx) => tx.query(`select ${info.proretset || info.typtype === 'c' ? '*' : 'f.f as v'} from ${Q(f)}(${a.map(([k, x]) => `${Q(k)} => ${$(x !== null && typeof x === 'object' ? JSON.stringify(x) : x)}`)}) f`, par));
      return [200, info.proretset ? r.rows : info.typtype === 'c' ? r.rows[0] : r.rows[0].v]; }
    const t = Q(pot), kje = [];
    for (const [k, x] of q) { if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k)) continue; const neg = x.startsWith('not.'), y = neg ? x.slice(4) : x, i = y.indexOf('.'), op = y.slice(0, i), w = y.slice(i + 1); let s;
      if (op === 'in') s = `${Q(k)}::text = any(${$(w.slice(1, -1).match(/"(?:[^"\\]|\\.)*"|[^,]+/g)?.map((z) => z.replace(/^"|"$/g, '').replace(/\\(.)/g, '$1')) || [])})`;
      else if (op === 'is') s = `${Q(k)} is ${{ null: 'null', true: 'true', false: 'false' }[w]}`; else if (OP[op]) s = `${Q(k)} ${OP[op]} ${$(w)}`; else throw new Error('filter ' + x);
      kje.push(neg ? `not (${s})` : s); }
    const W = kje.length ? ' where ' + kje.join(' and ') : '', sel = !q.get('select') || q.get('select') === '*' ? '*' : q.get('select').split(',').map((s) => Q(s.trim())).join(','), pref = h.prefer || '';
    const eden = (h.accept || '').includes('pgrst.object');
    const oblika = (r) => eden ? (r.length === 1 ? [200, r[0]] : [406, { code: 'PGRST116', message: 'ni ene vrstice', details: `The result contains ${r.length} rows` }]) : [200, r];
    if (m === 'GET' || m === 'HEAD') { let G = {}; if (pref.includes('count=')) { const n = Number((await kot(v, (tx) => tx.query(`select count(*) n from ${t}${W}`, par))).rows[0].n); G = { 'content-range': `*/${n}` }; if (m === 'HEAD') return [200, null, G]; }
      const O = (q.get('order') || '').split(',').filter(Boolean).map((o) => { const [k, s] = o.split('.'); return Q(k) + (s === 'desc' ? ' desc' : ''); });
      const [a, b] = (h.range || '').split('-').map(Number), lim = Math.min(1000, +(q.get('limit') || 1000), b >= a ? b - a + 1 : 1000), of = +(q.get('offset') || 0) || a || 0;
      return [...oblika((await kot(v, (tx) => tx.query(`select ${sel} from ${t}${W}${O.length ? ' order by ' + O : ''} limit ${lim} offset ${of}`, par))).rows), G]; }
    const vrni = pref.includes('return=representation') ? ` returning ${sel}` : '';
    if (m === 'POST') { const vr = [].concat(telo); if (!vr.length) return [201, null]; const st = [...new Set(vr.flatMap(Object.keys))]; let c = '';
      if (pref.includes('resolution=')) { const kl = q.get('on_conflict')?.split(',') || (await pg.query("select a.attname from pg_index i join pg_attribute a on a.attrelid=i.indrelid and a.attnum=any(i.indkey) where i.indrelid=$1::regclass and i.indisprimary", [pot])).rows.map((r) => r.attname); const ost = st.filter((s) => !kl.includes(s)); c = ` on conflict (${kl.map(Q)}) do ${pref.includes('ignore') || !ost.length ? 'nothing' : 'update set ' + ost.map((s) => `${Q(s)}=excluded.${Q(s)}`)}`; }
      const r = await kot(v, (tx) => tx.query(`insert into ${t} (${st.map(Q)}) select ${st.map(Q)} from jsonb_populate_recordset(null::${t}, $1::jsonb)${c}${vrni}`, [JSON.stringify(vr)])); return vrni ? oblika(r.rows) : [201, null]; }
    if (m === 'PATCH') { const s = Object.keys(telo).map((k) => `${Q(k)}=(jsonb_populate_record(null::${t}, ${$(JSON.stringify(telo))}::jsonb)).${Q(k)}`); await kot(v, (tx) => tx.query(`update ${t} set ${s}${W}`, par)); return [204, null]; }
    if (m === 'DELETE') { await kot(v, (tx) => tx.query(`delete from ${t}${W}`, par)); return [204, null]; }
    return [405, null];
  }
  return async function (req, res) { // vrne true, če je zahtevo obdelal
    const u = new URL(req.url, 'http://x'), x = u.pathname.match(/^\/(rest|auth|functions)\/v1\/(.+)$/); if (!x) return false;
    const glave = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
    const poslji = (s, t, g = {}) => { res.writeHead(s, { ...glave, 'content-type': 'application/json', ...g }); res.end(t === null || t === undefined || req.method === 'HEAD' ? (s === 200 && req.method !== 'HEAD' ? 'null' : undefined) : JSON.stringify(t)); return true; };
    if (req.method === 'OPTIONS') return poslji(200, null);
    let s = ''; for await (const k of req) s += k; let telo = null; try { telo = s ? JSON.parse(s) : null; } catch {}
    const v = vloga(req.headers);
    // Po ponovnem zagonu je baza prazna, brskalnik pa ima še staro prijavo: igralca dodaj nazaj, sicer Kepa ne ustvari sobe.
    if (v.uid && !znani.has(v.uid)) { znani.add(v.uid); await pg.query('insert into auth.users (id,is_anonymous) values ($1,true) on conflict (id) do nothing', [v.uid]); }
    try {
      if (x[1] === 'auth') return poslji(...await auth(x[2], req.method, u.searchParams, telo || {}, v));
      if (x[1] === 'rest') return poslji(...await rest(x[2], req.method, u.searchParams, telo, req.headers, v));
      const f = funkcije[x[2]]; return f ? poslji(...await f(telo || {}, v)) : poslji(404, { napaka: 'funkcije ni v razvoju' });
    } catch (e) { return poslji(e.code === '42501' ? 403 : 400, { message: e.message, code: e.code }); }
  };
}
