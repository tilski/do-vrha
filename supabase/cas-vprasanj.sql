-- Čas vprašanj na strežniku (3. 12. 2026)
-- Zaženi v Supabase: Dashboard › SQL Editor › New query › prilepi vse › Run. Lahko večkrat.
--
-- 1) zacetki: kdaj je igralec prvič odprl vprašanje. Igra po osvežitvi ali izbrisu podatkov strani
--    vpraša strežnik, koliko časa je že minilo (strežniška ura – ura naprave ne vpliva).
-- 2) zakleni_odgovore: odgovora, ki je že shranjen v igre.podrobnosti, se ne da več spremeniti
--    (ponovno igranje vprašanja po izbrisu podatkov strani ne prepiše prejšnjega rezultata).

create table if not exists zacetki (
  datum        date not null,
  uid          uuid not null default auth.uid(),
  vprasanje_id text not null,
  zacetek      timestamptz not null default now(),
  premor       integer not null default 0,        -- ms, ko čas stoji (AI preverja odgovor)
  primary key (datum, uid, vprasanje_id)
);
alter table zacetki enable row level security;  -- brez politik: dostop samo prek funkcij spodaj

-- Odpre vprašanje (prvič zapiše začetek) in vrne, koliko ms je že preteklo (brez premorov).
create or replace function zacni_vprasanje(p_datum date, p_vpr text) returns integer
language plpgsql security definer set search_path = public as $$
declare z zacetki; danes date := (now() at time zone 'Europe/Ljubljana')::date;
begin
  if auth.uid() is null then raise exception 'Ni prijave'; end if;
  if p_datum < danes - 1 or p_datum > danes + 1 then raise exception 'Napačen datum'; end if;
  insert into zacetki (datum, uid, vprasanje_id) values (p_datum, auth.uid(), left(p_vpr, 80))
    on conflict do nothing;
  select * into z from zacetki where datum = p_datum and uid = auth.uid() and vprasanje_id = left(p_vpr, 80);
  return greatest(0, (extract(epoch from now() - z.zacetek) * 1000)::integer - z.premor);
end $$;

-- Premor (čas stoji, ko AI preverja odgovor) zapiše SAMO Edge Function preveri-odgovor (service role)
-- za dejansko trajanje preverjanja: največ 13 s na klic in 45 s na vprašanje.
drop function if exists premor_vprasanja(date, text, integer);
create or replace function ai_premor(p_uid uuid, p_vid text, p_ms integer) returns void
language sql security definer set search_path = public as $$
  update zacetki set premor = least(45000, premor + least(13000, greatest(0, p_ms)))
  where uid = p_uid and vprasanje_id = p_vid
    and datum = (select max(datum) from zacetki where uid = p_uid and vprasanje_id = p_vid
                 and datum >= (now() at time zone 'Europe/Ljubljana')::date - 1);
$$;

revoke all on function zacni_vprasanje(date, text) from public, anon;
grant execute on function zacni_vprasanje(date, text) to authenticated;
revoke all on function ai_premor(uuid, text, integer) from public, anon, authenticated;
grant execute on function ai_premor(uuid, text, integer) to service_role;

create or replace function zakleni_odgovore() returns trigger
language plpgsql as $$
declare k text;
begin
  for k in select jsonb_object_keys(coalesce(old.podrobnosti, '{}')) loop
    if (new.podrobnosti -> k) is distinct from (old.podrobnosti -> k)
       or (new.odgovori -> k) is distinct from (old.odgovori -> k) then
      raise exception 'Odgovor na vprašanje % je že shranjen', k;
    end if;
  end loop;
  return new;
end $$;

drop trigger if exists zakleni_odgovore on igre;
create trigger zakleni_odgovore before update on igre
  for each row execute function zakleni_odgovore();

-- stare začetke (starejše od 7 dni) lahko kdaj pobrišeš:
-- delete from zacetki where datum < current_date - 7;
