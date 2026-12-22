-- Strežnik vodi igro (22. 12. 2026). Zaženi v Supabase PO vseh prejšnjih datotekah, tik pred objavo nove igre. Lahko večkrat.
-- Po tem stara različica igre ne more več shranjevati – objavi novo igro in funkciji igra + preveri-odgovor hkrati.

-- 1) RAZPORED: katera vprašanja so na vrsti kateri dan. Polni ga npm run nacrt.
create table if not exists dnevi (
  datum        date not null,
  mesto        smallint not null check (mesto between 1 and 8),
  vprasanje_id text not null references vprasanja(id) on update cascade,
  primary key (datum, mesto),
  unique (datum, vprasanje_id)
);
create index if not exists dnevi_vprasanje on dnevi (vprasanje_id);
alter table dnevi enable row level security;  -- brez politik: razporeda ne vidi nihče

-- vprašanje je lahko na vrsti samo enkrat (zgodovina pred 22. 12. ima 11 starih ponovitev)
create or replace function dnevi_brez_ponovitev() returns trigger
language plpgsql set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('dnevi'));
  if new.datum >= date '2026-12-22' and exists
     (select 1 from dnevi where vprasanje_id = new.vprasanje_id and datum <> new.datum) then
    raise exception 'Vprašanje % je že bilo na vrsti', new.vprasanje_id;
  end if;
  return new;
end $$;
drop trigger if exists dnevi_brez_ponovitev on dnevi;
create trigger dnevi_brez_ponovitev before insert or update on dnevi
  for each row execute function dnevi_brez_ponovitev();

-- 2) PODOBNA VPRAŠANJA: delež skupnih odgovorov (a < b). Polni ga npm run nacrt.
create table if not exists podobna (
  a text not null references vprasanja(id) on update cascade on delete cascade,
  b text not null references vprasanja(id) on update cascade on delete cascade,
  delez real not null,
  primary key (a, b), check (a < b)
);
alter table podobna enable row level security;

-- 3) ODGOVORI, REDKOST IN VPRAŠANJA NISO VEČ JAVNI – igra jih ne pošilja v brskalnik
drop policy if exists "branje" on odgovori;
drop policy if exists "branje" on redkost;
drop policy if exists "branje" on vprasanja;

-- 4) IGRE: piše samo strežnik; današnje igre drugih vidiš šele, ko svojo končaš
alter table igre add column if not exists sumljivo boolean not null default false;
drop policy if exists "svoja igra - vpis" on igre;
drop policy if exists "svoja igra - posodobitev" on igre;

create or replace function koncal_dan(p_datum date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from igre where datum = p_datum and uid = auth.uid() and koncano);
$$;
revoke all on function koncal_dan(date) from public;
grant execute on function koncal_dan(date) to anon, authenticated;

drop policy if exists "branje" on igre;
create policy "branje" on igre for select using (
  uid = auth.uid()
  or (not sumljivo and (datum < (now() at time zone 'Europe/Ljubljana')::date or (select koncal_dan(datum))))
);

-- 5) SIGNALI TIPKANJA (samo strežnik)
create table if not exists signali (
  datum date not null, uid uuid not null, vprasanje_id text not null,
  podatki jsonb not null default '{}', razlog text, ustvarjeno timestamptz not null default now(),
  primary key (datum, uid, vprasanje_id)
);
alter table signali enable row level security;

-- 6) FUNKCIJE ZA STREŽNIK
create or replace function zacni_vprasanje_za(p_uid uuid, p_datum date, p_vpr text) returns integer
language plpgsql security definer set search_path = public as $$
declare z zacetki;
begin
  insert into zacetki (datum, uid, vprasanje_id) values (p_datum, p_uid, p_vpr) on conflict do nothing;
  select * into z from zacetki where datum = p_datum and uid = p_uid and vprasanje_id = p_vpr;
  return greatest(0, (extract(epoch from clock_timestamp() - z.zacetek) * 1000)::integer - z.premor);
end $$;

-- c = koliko drugih igralcev je danes dalo ta odgovor, t = koliko jih je sploh odgovorilo
create or replace function stej_odgovor(p_uid uuid, p_datum date, p_vpr text, p_odg text)
returns table (c bigint, t bigint)
language sql stable security definer set search_path = public as $$
  select count(*) filter (where odgovori ->> p_vpr = p_odg), count(*)
  from igre where datum = p_datum and uid <> p_uid and not sumljivo and odgovori ? p_vpr;
$$;

-- Zapiše en odgovor. Že zapisanega ne spremeni (dvojni klik, dva zavihka). Metre sešteje baza.
create or replace function zapisi_odgovor(p_uid uuid, p_datum date, p_vpr text, p_odg text, p_pod jsonb)
returns igre
language plpgsql security definer set search_path = public as $$
declare g igre; pod jsonb;
begin
  insert into igre (datum, uid) values (p_datum, p_uid) on conflict do nothing;
  select * into g from igre where datum = p_datum and uid = p_uid for update;
  if g.koncano or g.podrobnosti ? p_vpr then return g; end if;
  if not exists (select 1 from dnevi where datum = p_datum and vprasanje_id = p_vpr) then
    raise exception 'Vprašanje ni na vrsti';
  end if;
  pod := g.podrobnosti || jsonb_build_object(p_vpr, p_pod);
  update igre set
    podrobnosti = pod,
    odgovori = case when p_odg is null then odgovori else odgovori || jsonb_build_object(p_vpr, p_odg) end,
    vm = (select coalesce(sum((value ->> 'vm')::integer), 0) from jsonb_each(pod)),
    koncano = (select count(*) from jsonb_object_keys(pod)) >= (select count(*) from dnevi where datum = p_datum)
  where datum = p_datum and uid = p_uid returning * into g;
  return g;
end $$;

-- za začetni zaslon aplikacije: samo področja današnjih vprašanj, brez besedila
create or replace function danasnja_podrocja() returns table (mesto smallint, podrocje text, slovenija boolean)
language sql stable security definer set search_path = public as $$
  select d.mesto, k.ime, v.slovenija from dnevi d join vprasanja v on v.id = d.vprasanje_id join kategorije k on k.id = v.kategorija_id
  where d.datum = (now() at time zone 'Europe/Ljubljana')::date order by d.mesto;
$$;

revoke all on function zacni_vprasanje(date, text) from public, anon, authenticated;
revoke all on function zacni_vprasanje_za(uuid, date, text), stej_odgovor(uuid, date, text, text), zapisi_odgovor(uuid, date, text, text, jsonb) from public, anon, authenticated;
grant execute on function zacni_vprasanje_za(uuid, date, text), stej_odgovor(uuid, date, text, text), zapisi_odgovor(uuid, date, text, text, jsonb) to service_role;
grant execute on function danasnja_podrocja() to anon, authenticated;
