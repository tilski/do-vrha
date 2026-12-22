# Objava prenove (šele po Tilenovem preizkusu)

Stara igra po koraku 3 ne more več shranjevati, zato naredi korake 2–5 zapored, najbolje takoj po polnoči.

1. `npm test`, `npm run dev` + `npm run test:brskalnik`, ročni preizkus na telefonu.
2. Skrivnost: `npx -y supabase@2.58.5 secrets set NOTRANJI_KLJUC=<naključno> --project-ref bwcipetdvzkiqxaomwmb`
3. Supabase › SQL Editor: `supabase/streznik-igra.sql`, nato takoj `npm run nacrt -- --dni 21` (zapiše tudi zgodovino).
4. Funkciji: `functions deploy igra --no-verify-jwt` in `functions deploy preveri-odgovor --no-verify-jwt` (isti --project-ref).
5. Združi vejo `prenova` v main in potisni (GitHub Pages objavi v ~1 min). Odigraj eno igro na dovrha.top.
6. Nova zaloga: šele PO koraku 3 `npm run zaloga -- --produkcija --zares`, nato `npm run nacrt`. (Pred zapisom zgodovine bi se stara izbira izračunala narobe; ukaz se v tem primeru ustavi.)
7. Kepa: `supabase/kepa.sql` v SQL Editor, `functions deploy kepa --no-verify-jwt`, v `.github/workflows` dodaj `igra/kepa.html` v seznam datotek. Odigraj igro z dvema napravama.
8. Rutini (22:00 ocene, 03:00 pregled) preveri: `redkost --izvozi-dan` zdaj bere tabelo `dnevi`.

Nazaj: povrni politike »branje« (odgovori, redkost, vprasanja, igre) in »svoja igra« iz `shema.sql`/`redkost.sql`,
`grant execute on function zacni_vprasanje(date,text) to authenticated`, prejšnjo funkcijo preveri-odgovor ter commit na main.
