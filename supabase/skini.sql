-- Skini (videz lika): kateri skini so igralčevi.
-- Zaženi enkrat v Supabase → SQL Editor (po shema.sql).
--
-- Klasik je zastonj za vse in ga v tabeli ni.
-- Plačljive skine vpiše samo funkcija stripe-webhook (s service_role ključem), ko Stripe potrdi plačilo.
-- Smučarja si igralec odklene sam s funkcijo odkleni_skin_vrh(), a samo, če ima v bazi igro, ki je prišla na vrh.

create table if not exists skini_kupljeni (
  uid          uuid not null references auth.users on delete cascade,
  skin         text not null,
  vir          text not null check (vir in ('nakup', 'vrh')),
  stripe_seja  text unique,                        -- id Stripe Checkout seje (pri nakupu)
  ustvarjeno   timestamptz not null default now(),
  primary key (uid, skin)
);

alter table skini_kupljeni enable row level security;
drop policy if exists "svoji skini - branje" on skini_kupljeni;
create policy "svoji skini - branje" on skini_kupljeni for select to authenticated using (uid = auth.uid());
-- vpisa za igralce ni: nakupe vpiše strežnik, vrh pa spodnja funkcija

-- Odklene Smučarja, če je igralec kdaj prišel na vrh (1849 višinskih metrov = od Aljaževega doma do Triglava).
create or replace function odkleni_skin_vrh() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return false; end if;
  if not exists (select 1 from igre where uid = auth.uid() and koncano and vm >= 1849) then return false; end if;
  insert into skini_kupljeni (uid, skin, vir) values (auth.uid(), 'smucar', 'vrh') on conflict do nothing;
  return true;
end $$;

revoke all on function odkleni_skin_vrh() from public;
grant execute on function odkleni_skin_vrh() to authenticated;
