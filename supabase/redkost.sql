-- Vnaprej določena redkost odgovorov (oceni jo AI s scripts/redkost.js).
-- Igra iz nje izračuna metre: vsak odgovor je vreden enako za vse igralce, ne glede na to, kdaj igrajo.
-- Ločena tabela, da je npm run baza (ki zamenja odgovore iz datotek) ne pobriše.
-- Zaženi enkrat v Supabase: Dashboard › SQL Editor › prilepi › Run.

create table if not exists redkost (
  vprasanje_id  text not null references vprasanja(id) on update cascade on delete cascade,
  odgovor       text not null,                  -- enako kot odgovori.odgovor
  delez         real not null check (delez > 0 and delez <= 1),  -- ocenjen delež ljudi s tem odgovorom (0,05 = 5 %)
  model         text,                           -- kateri AI je ocenil (null = ročno)
  posodobljeno  timestamptz not null default now(),
  primary key (vprasanje_id, odgovor)
);

alter table redkost enable row level security;
drop policy if exists "branje" on redkost;
create policy "branje" on redkost for select using (true);
