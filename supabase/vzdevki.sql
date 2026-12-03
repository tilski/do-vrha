-- Prepoved žaljivih vzdevkov in imen skupin (3. 12. 2026)
-- Zaženi v Supabase: Dashboard › SQL Editor › New query › prilepi vse › Run. Lahko večkrat.
-- Isti seznam je v igra/src.html (zaljivo) – za takojšnje sporočilo v igri. Ob spremembi popravi oba.

create or replace function vzdevek_dovoljen(v text) returns boolean
language plpgsql immutable as $$
declare s text; t text;
begin
  if v is null then return true; end if;
  -- male črke, brez šumnikov, »l33t« števke v črke, ostalo v presledke, ponovljene črke v eno (niggger → niger)
  s := translate(lower(v), 'čšžćđáàäéèëíìóòöúùü013457@$!|', 'cszcdaaaeeeiiooouuuoieastasii');
  s := regexp_replace(s, '[^a-z]+', ' ', 'g');
  s := regexp_replace(s, '([a-z])\1+', '\1', 'g');
  t := regexp_replace(replace(s, ' ', ''), '([a-z])\1+', '\1', 'g');
  -- deli besed (tudi skriti v daljšem imenu ali s presledki med črkami)
  if t ~ '(porn|sperm|kurac|kurc|pizd|picka|pick[aeu]|jeb[aeiou]|fuck|niger|niga|nigr|cigan|peder|buzer|kurb|drolj|hitler|nazi|pedofil|penis|vagin|seks|sex|retard|debil|kreten|cock|pusy|dildo|vibrator|kondom|fafa|kuzl|prasic|spreminator|rakij)' then
    return false;
  end if;
  -- kratke besede samo kot cele besede (gej, ne pa Sergej)
  if s ~ '(^| )(gej|gay|fuk|fag|cum|kys|anal|sranje|drek|rit|joski|tits)( |$)' then
    return false;
  end if;
  return true;
end $$;

-- obstoječi žaljivi vzdevki (pregled 3. 12. 2026) – igralec ostane, le vzdevek se izbriše
update profili set vzdevek = null where vzdevek is not null and not vzdevek_dovoljen(vzdevek);

alter table profili drop constraint if exists profili_vzdevek_dovoljen;
alter table profili add constraint profili_vzdevek_dovoljen check (vzdevek_dovoljen(vzdevek));

alter table skupine drop constraint if exists skupine_ime_dovoljeno;
alter table skupine add constraint skupine_ime_dovoljeno check (vzdevek_dovoljen(ime)) not valid;

-- kaj je ostalo (za pregled)
select vzdevek from profili where vzdevek is not null order by ustvarjeno desc;
