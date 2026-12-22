-- »Kepa«: igra za 2–8 prijateljev v sobi s kodo (22. 12. 2026). Zaženi PO streznik-igra.sql. Lahko večkrat.
-- Vsi imajo isto vprašanje. Kdor drži kepo, odgovori in jo poda naprej. Ko skriti čas poteče, se kepa razleti in vzame srce.
-- Časa poka brskalnik nikoli ne dobi. Čas teče v bazi: pok se izvede ob prvem naslednjem klicu, zato ne rabi opravila v ozadju.

create table if not exists kepa_sobe (
  koda         text primary key check (koda ~ '^[A-Z]{4}$'),
  gostitelj    uuid not null,
  stanje       text not null default 'cakanje' check (stanje in ('cakanje','igra','konec')),
  verzija      integer not null default 1,          -- brskalnik dobi celo stanje samo, če se je spremenilo
  runda        integer not null default 0,
  vprasanje_id text references vprasanja(id) on update cascade on delete set null,
  bila         text[] not null default '{}',        -- vprašanja, ki so v tej sobi že bila
  uporabljeni  text[] not null default '{}',        -- odgovori na trenutno vprašanje
  na_vrsti     uuid,
  zacne_ob     timestamptz,
  pok_ob       timestamptz,                         -- SKRIVNOST
  dogodki      jsonb not null default '[]',         -- zadnjih 12, za animacije
  dogodek_st   integer not null default 0,
  zmagovalec   uuid,
  ustvarjeno   timestamptz not null default now()
);
create table if not exists kepa_igralci (
  koda     text not null references kepa_sobe(koda) on delete cascade,
  uid      uuid not null references auth.users(id) on delete cascade,
  mesto    integer not null,
  ime      text not null,
  srca     smallint not null default 0,
  metr     smallint not null default 0,             -- 0–100, pri 100 dodatno srce
  mesto_konec smallint,                             -- 1 = zmagovalec
  podaj    integer not null default 0,
  naj      text, naj_delez real,                    -- najredkejši odgovor
  viden    timestamptz not null default now(),
  primary key (koda, uid)
);
alter table kepa_sobe enable row level security;     -- brez politik: neposredno ne bere in ne piše nihče
alter table kepa_igralci enable row level security;

-- ---------- notranje funkcije (kličejo jih samo spodnje) ----------
create or replace function kepa_dogodek(s kepa_sobe, d jsonb) returns kepa_sobe
language plpgsql set search_path = public as $$
begin
  s.dogodek_st := s.dogodek_st + 1; s.verzija := s.verzija + 1;
  s.dogodki := (select coalesce(jsonb_agg(x order by n), '[]') from (
    select x, n from jsonb_array_elements(s.dogodki || jsonb_build_array(d || jsonb_build_object('st', s.dogodek_st))) with ordinality t(x, n) order by n desc limit 12) z);
  return s;
end $$;

create or replace function kepa_naslednji(p_koda text, p_uid uuid) returns uuid
language sql stable set search_path = public as $$
  select uid from kepa_igralci i where koda = p_koda and srca > 0 and uid <> p_uid
  order by (mesto <= (select mesto from kepa_igralci where koda = p_koda and uid = p_uid)), mesto limit 1;
$$;

-- novo vprašanje in nov skriti čas (10–30 s). Samo vprašanja preteklih dnevnih izzivov: današnjih in prihodnjih Kepa ne izda.
create or replace function kepa_krog(s kepa_sobe, p_zacne uuid, p_premor interval) returns kepa_sobe
language plpgsql set search_path = public as $$
declare danes date := (now() at time zone 'Europe/Ljubljana')::date; q text;
begin
  for i in 1..2 loop
    select v.id into q from vprasanja v
     where v.aktivno and v.id <> all (s.bila) and (select count(*) from odgovori o where o.vprasanje_id = v.id) >= 40
       and exists (select 1 from dnevi d where d.vprasanje_id = v.id and d.datum < danes)
       and not exists (select 1 from dnevi d where d.vprasanje_id = v.id and d.datum >= danes)
     order by random() limit 1;
    exit when q is not null; s.bila := '{}';          -- vsa so že bila: začni znova
  end loop;
  if q is null then raise exception 'ni_vprasanj'; end if;
  s.vprasanje_id := q; s.bila := s.bila || q; s.uporabljeni := '{}'; s.runda := s.runda + 1; s.na_vrsti := p_zacne;
  s.zacne_ob := clock_timestamp() + p_premor;
  s.pok_ob := s.zacne_ob + make_interval(secs => 10 + random() * 20);
  s.verzija := s.verzija + 1;
  return s;
end $$;

create or replace function kepa_shrani(s kepa_sobe) returns void
language sql set search_path = public as $$
  update kepa_sobe set gostitelj = s.gostitelj, stanje = s.stanje, verzija = s.verzija, runda = s.runda, vprasanje_id = s.vprasanje_id, bila = s.bila,
    uporabljeni = s.uporabljeni, na_vrsti = s.na_vrsti, zacne_ob = s.zacne_ob, pok_ob = s.pok_ob, dogodki = s.dogodki, dogodek_st = s.dogodek_st, zmagovalec = s.zmagovalec
  where koda = s.koda;
$$;

-- igralec izpade; vrne true, če je igre konec
create or replace function kepa_izpad(p_koda text, p_uid uuid) returns boolean
language plpgsql set search_path = public as $$
declare zivi integer;
begin
  update kepa_igralci set srca = 0, mesto_konec = (select count(*) from kepa_igralci where koda = p_koda and srca > 0 and uid <> p_uid) + 1
   where koda = p_koda and uid = p_uid and mesto_konec is null;
  select count(*) into zivi from kepa_igralci where koda = p_koda and srca > 0;
  if zivi = 1 then update kepa_igralci set mesto_konec = 1 where koda = p_koda and srca > 0; end if;
  return zivi <= 1;
end $$;

create or replace function kepa_konec(s kepa_sobe) returns kepa_sobe
language plpgsql set search_path = public as $$
begin
  s.stanje := 'konec'; s.pok_ob := null; s.na_vrsti := null;
  s.zmagovalec := (select uid from kepa_igralci where koda = s.koda and srca > 0 limit 1);
  return kepa_dogodek(s, jsonb_build_object('tip', 'konec', 'uid', s.zmagovalec));
end $$;

-- izvede pok, če je čas potekel. 0,6 s pribitka za pot odgovora po omrežju. Soba mora biti zaklenjena.
create or replace function kepa_pok(s kepa_sobe) returns kepa_sobe
language plpgsql set search_path = public as $$
declare i kepa_igralci; zrtev uuid; konec boolean;
begin
  if s.stanje <> 'igra' or s.pok_ob is null or clock_timestamp() <= s.pok_ob + interval '600 milliseconds' then return s; end if;
  zrtev := s.na_vrsti;
  update kepa_igralci set srca = case when viden < clock_timestamp() - interval '25 seconds' then 0 else greatest(0, srca - 1) end
   where koda = s.koda and uid = zrtev returning * into i;
  s := kepa_dogodek(s, jsonb_build_object('tip', 'pok', 'uid', zrtev, 'srca', i.srca));
  konec := i.srca = 0 and kepa_izpad(s.koda, zrtev);
  if konec then return kepa_konec(s); end if;
  return kepa_krog(s, kepa_naslednji(s.koda, zrtev), interval '4500 milliseconds');
end $$;

create or replace function kepa_ime(p_ime text) returns text
language plpgsql immutable set search_path = public as $$
declare i text := btrim(regexp_replace(coalesce(p_ime, ''), '\s+', ' ', 'g'));
begin
  if char_length(i) not between 2 and 16 or i ~ '[<>"\\/]' then raise exception 'ime'; end if;
  if not vzdevek_dovoljen(i) then raise exception 'ime_nedovoljeno'; end if;
  return i;
end $$;

-- ---------- za igralce ----------
create or replace function kepa_ustvari(p_ime text) returns text
language plpgsql security definer set search_path = public as $$
declare k text; ja uuid := auth.uid(); im text := kepa_ime(p_ime); crke text := 'ABCDEFGHJKLMNPRSTUVZ';
begin
  if ja is null then raise exception 'prijava'; end if;
  delete from kepa_sobe where ustvarjeno < now() - interval '1 day';
  if (select count(*) from kepa_sobe where gostitelj = ja and ustvarjeno > now() - interval '1 hour') >= 20 then raise exception 'prevec_sob'; end if;
  loop
    k := (select string_agg(substr(crke, 1 + floor(random() * length(crke))::integer, 1), '') from generate_series(1, 4));
    continue when not vzdevek_dovoljen(k);
    insert into kepa_sobe (koda, gostitelj) values (k, ja) on conflict do nothing;
    exit when found;
  end loop;
  insert into kepa_igralci (koda, uid, mesto, ime) values (k, ja, 1, im);
  return k;
end $$;

create or replace function kepa_pridruzi(p_koda text, p_ime text) returns text
language plpgsql security definer set search_path = public as $$
declare s kepa_sobe; ja uuid := auth.uid(); im text;
begin
  if ja is null then raise exception 'prijava'; end if;
  select * into s from kepa_sobe where koda = upper(btrim(p_koda)) for update;
  if not found then raise exception 'ni_sobe'; end if;
  if exists (select 1 from kepa_igralci where koda = s.koda and uid = ja) then  -- vrnitev v isto sobo
    update kepa_igralci set viden = clock_timestamp() where koda = s.koda and uid = ja; return s.koda;
  end if;
  im := kepa_ime(p_ime);
  if s.stanje = 'igra' then raise exception 'ze_tece'; end if;
  delete from kepa_igralci where koda = s.koda and viden < clock_timestamp() - interval '30 seconds';  -- kdor je zaprl stran, ne zaseda mesta
  if (select count(*) from kepa_igralci where koda = s.koda) >= 8 then raise exception 'polna'; end if;
  if exists (select 1 from kepa_igralci where koda = s.koda and lower(ime) = lower(im)) then raise exception 'ime_zasedeno'; end if;
  insert into kepa_igralci (koda, uid, mesto, ime) values (s.koda, ja, coalesce((select max(mesto) from kepa_igralci where koda = s.koda), 0) + 1, im);
  update kepa_sobe set verzija = verzija + 1 where koda = s.koda;
  return s.koda;
end $$;

create or replace function kepa_zacni(p_koda text) returns void
language plpgsql security definer set search_path = public as $$
declare s kepa_sobe; ja uuid := auth.uid();
begin
  select * into s from kepa_sobe where koda = p_koda for update;
  if not found then raise exception 'ni_sobe'; end if;
  if s.stanje = 'igra' then return; end if;
  if s.gostitelj is distinct from ja then raise exception 'ni_gostitelj'; end if;
  delete from kepa_igralci where koda = s.koda and uid <> ja and viden < clock_timestamp() - interval '15 seconds';
  if (select count(*) from kepa_igralci where koda = s.koda) < 2 then raise exception 'premalo'; end if;
  update kepa_igralci set srca = 3, metr = 0, mesto_konec = null, podaj = 0, naj = null, naj_delez = null where koda = s.koda;
  s.stanje := 'igra'; s.zmagovalec := null; s.runda := 0;
  s := kepa_dogodek(s, '{"tip":"zacetek"}');
  s := kepa_krog(s, (select uid from kepa_igralci where koda = s.koda order by random() limit 1), interval '5 seconds');
  perform kepa_shrani(s);
end $$;

create or replace function kepa_odidi(p_koda text) returns void
language plpgsql security definer set search_path = public as $$
declare s kepa_sobe; ja uuid := auth.uid(); nasl uuid; konec boolean;
begin
  select * into s from kepa_sobe where koda = p_koda for update;
  if not found or not exists (select 1 from kepa_igralci where koda = p_koda and uid = ja) then return; end if;
  if s.stanje = 'igra' and exists (select 1 from kepa_igralci where koda = p_koda and uid = ja and srca > 0) then
    nasl := kepa_naslednji(s.koda, ja);
    s := kepa_dogodek(s, jsonb_build_object('tip', 'odsel', 'uid', ja, 'ime', (select ime from kepa_igralci where koda = p_koda and uid = ja)));
    konec := kepa_izpad(s.koda, ja);
    if konec then s := kepa_konec(s);
    elsif s.na_vrsti = ja then s.na_vrsti := nasl; s.pok_ob := greatest(s.pok_ob, clock_timestamp() + interval '8 seconds'); end if;
  end if;
  delete from kepa_igralci where koda = p_koda and uid = ja;
  if not exists (select 1 from kepa_igralci where koda = p_koda) then delete from kepa_sobe where koda = p_koda; return; end if;
  if s.gostitelj = ja then s.gostitelj := (select uid from kepa_igralci where koda = p_koda order by viden < clock_timestamp() - interval '15 seconds', mesto limit 1); end if;
  s.verzija := s.verzija + 1; perform kepa_shrani(s);
end $$;

-- Stanje sobe. Če se od p_v ni nič spremenilo, vrne samo {"v":…}. Skritega časa ni nikjer v odgovoru.
create or replace function kepa_stanje(p_koda text, p_v integer default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s kepa_sobe; ja uuid := auth.uid(); m kepa_igralci; n kepa_sobe; odsoten boolean;
begin
  select * into m from kepa_igralci where koda = p_koda and uid = ja;
  if not found then raise exception 'nisi_v_sobi'; end if;
  if m.viden < clock_timestamp() - interval '4 seconds' then update kepa_igralci set viden = clock_timestamp() where koda = p_koda and uid = ja; end if;
  select * into s from kepa_sobe where koda = p_koda;
  -- gostitelj je zaprl stran → vodenje prevzame, kdor je tu
  if s.stanje <> 'igra' and s.gostitelj <> ja and not exists (select 1 from kepa_igralci where koda = p_koda and uid = s.gostitelj and viden > clock_timestamp() - interval '20 seconds') then
    update kepa_sobe set gostitelj = ja, verzija = verzija + 1 where koda = p_koda returning * into s; end if;
  if s.stanje = 'igra' then
    -- kdor drži kepo in ga ni več, ne zadržuje ostalih
    odsoten := clock_timestamp() > s.zacne_ob and exists (select 1 from kepa_igralci where koda = p_koda and uid = s.na_vrsti and viden < clock_timestamp() - interval '25 seconds');
    if odsoten or clock_timestamp() > s.pok_ob + interval '600 milliseconds' then
      select * into s from kepa_sobe where koda = p_koda for update;
      if odsoten and s.stanje = 'igra' and s.na_vrsti <> ja and exists (select 1 from kepa_igralci where koda = p_koda and uid = s.na_vrsti and viden < clock_timestamp() - interval '25 seconds')
        then s.pok_ob := least(s.pok_ob, clock_timestamp() - interval '1 second'); end if;
      n := kepa_pok(s);
      if n.verzija <> s.verzija then perform kepa_shrani(n); s := n; end if;
    end if;
  end if;
  if s.verzija = p_v and s.stanje <> 'cakanje' then return jsonb_build_object('v', s.verzija); end if;
  return jsonb_build_object('v', s.verzija, 'koda', s.koda, 'stanje', s.stanje, 'gostitelj', s.gostitelj, 'runda', s.runda, 'na_vrsti', s.na_vrsti,
    'cez_ms', greatest(0, (extract(epoch from s.zacne_ob - clock_timestamp()) * 1000)::integer), 'uporabljeni', to_jsonb(s.uporabljeni), 'dogodki', s.dogodki, 'zmagovalec', s.zmagovalec,
    'vprasanje', (select jsonb_build_object('t', vprasanje, 'h', namig, 's', slovenija) from vprasanja where id = s.vprasanje_id and s.stanje = 'igra'),
    'igralci', (select jsonb_agg(jsonb_build_object('uid', uid, 'ime', ime, 'srca', srca, 'metr', metr, 'mesto_konec', mesto_konec, 'podaj', podaj, 'naj', naj,
      'tu', viden > clock_timestamp() - interval '15 seconds') order by mesto) from kepa_igralci where koda = s.koda));
end $$;

-- ---------- za strežnik (funkcija kepa) ----------
-- p_tocke: koliko redek odgovor napolni merilnik za dodatno srce
create or replace function kepa_odgovor(p_uid uuid, p_koda text, p_runda integer, p_odg text, p_tocke integer, p_delez real) returns text
language plpgsql security definer set search_path = public as $$
declare s kepa_sobe; i kepa_igralci; n integer; srce boolean := false;
begin
  select * into s from kepa_sobe where koda = p_koda for update;
  if not found then return 'ni_sobe'; end if;
  n := s.verzija; s := kepa_pok(s); if s.verzija <> n then perform kepa_shrani(s); end if;
  if s.stanje <> 'igra' or s.runda <> p_runda or s.na_vrsti is distinct from p_uid then return 'prepozno'; end if;
  if clock_timestamp() < s.zacne_ob then return 'prezgodaj'; end if;
  if p_odg = any (s.uporabljeni) then return 'uporabljen'; end if;
  select * into i from kepa_igralci where koda = p_koda and uid = p_uid;
  i.metr := i.metr + p_tocke;
  if i.metr >= 100 then
    if i.srca < 4 then i.srca := i.srca + 1; i.metr := i.metr - 100; srce := true; else i.metr := 100; end if;
  end if;
  update kepa_igralci set metr = i.metr, srca = i.srca, podaj = podaj + 1, viden = clock_timestamp(),
    naj = case when naj_delez is null or p_delez < naj_delez then p_odg else naj end, naj_delez = least(naj_delez, p_delez) where koda = p_koda and uid = p_uid;
  s.uporabljeni := s.uporabljeni || p_odg;
  s.na_vrsti := kepa_naslednji(p_koda, p_uid);
  -- naslednji ima vsaj 8 s, po četrti podaji vsakič 0,4 s manj (najmanj 3 s) – sicer med hitrimi igralci kepa nikoli ne bi počila
  s.pok_ob := greatest(s.pok_ob, clock_timestamp() + make_interval(secs => greatest(3, 8 - 0.4 * greatest(0, cardinality(s.uporabljeni) - 4))));
  s := kepa_dogodek(s, jsonb_build_object('tip', 'podaja', 'uid', p_uid, 'komu', s.na_vrsti, 'odgovor', p_odg, 'tocke', p_tocke, 'srce', srce));
  perform kepa_shrani(s);
  return 'sprejeto';
end $$;

revoke all on function kepa_dogodek(kepa_sobe, jsonb), kepa_naslednji(text, uuid), kepa_krog(kepa_sobe, uuid, interval), kepa_shrani(kepa_sobe), kepa_izpad(text, uuid),
  kepa_konec(kepa_sobe), kepa_pok(kepa_sobe), kepa_ime(text), kepa_odgovor(uuid, text, integer, text, integer, real),
  kepa_ustvari(text), kepa_pridruzi(text, text), kepa_zacni(text), kepa_odidi(text), kepa_stanje(text, integer) from public, anon, authenticated;
grant execute on function kepa_odgovor(uuid, text, integer, text, integer, real) to service_role;
grant execute on function kepa_ustvari(text), kepa_pridruzi(text, text), kepa_zacni(text), kepa_odidi(text), kepa_stanje(text, integer) to authenticated;
