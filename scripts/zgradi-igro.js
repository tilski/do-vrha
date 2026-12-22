// Zgradi igro iz mape igra/ v obliko, ki jo aplikacija lahko naloži.
// Zaženi: npm run igra
//
// Vprašanja niso več v kodi – igra jih ob zagonu naloži iz Supabase (glej supabase/shema.sql).
// Sem se vgradita samo naslov baze in javni ključ iz .env.
const fs = require('fs');
const path = require('path');
const beriEnv = require('./env');

const koren = path.join(__dirname, '..');
const igra = (f) => path.join(koren, 'igra', f);

// Vstavi točkovanje (isti vir kot strežnik) in naslov baze.
function sestavi(supa, vir = 'src.html') {
  let src = fs.readFileSync(igra(vir), 'utf8'); if (vir === 'src.html' && !src.includes('/*LIK*/')) throw new Error(vir + ': manjka oznaka /*LIK*/');
  src = src.replace('/*LIK*/', () => fs.readFileSync(igra('lik.js'), 'utf8'));
  if (vir !== 'src.html') { if (!src.includes('/*SUPA*/null')) throw new Error(vir + ': manjka oznaka /*SUPA*/null'); return src.replace('/*SUPA*/null', () => supa); }
  for (const o of ['/*SUPA*/null', '/*TOCKOVANJE*/']) if (!src.includes(o)) throw new Error('igra/src.html: manjka oznaka ' + o);
  const tocke = fs.readFileSync(path.join(koren, 'supabase/functions/igra/tockovanje.mjs'), 'utf8').replace(/^export /gm, '');
  return src.replace('/*SUPA*/null', () => supa).replace('/*TOCKOVANJE*/', () => tocke);
}
module.exports = { sestavi };
if (require.main !== module) return;

const env = beriEnv();
const url = env.EXPO_PUBLIC_SUPABASE_URL || '';
const kljuc = env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';
if (!url || !kljuc) console.warn('Opozorilo: v .env manjka EXPO_PUBLIC_SUPABASE_URL ali EXPO_PUBLIC_SUPABASE_ANON_KEY – igra ne bo mogla naložiti vprašanj.');
const supa = url && kljuc ? JSON.stringify({ url: url.replace(/\/$/, ''), key: kljuc }) : 'null';

const png = (f) => 'data:image/png;base64,' + fs.readFileSync(igra(f)).toString('base64');
let html = sestavi(supa);
fs.writeFileSync(igra('index.html'), html); // za zagon v brskalniku
fs.writeFileSync(igra('kepa.html'), sestavi(supa, 'kepa-src.html')); // igra za več igralcev
html = html.replace("'dem_core.png'", `'${png('dem_core.png')}'`).replace("'dem_ring.png'", `'${png('dem_ring.png')}'`);
fs.mkdirSync(path.join(koren, 'assets/igra'), { recursive: true });
fs.writeFileSync(
  path.join(koren, 'assets/igra/igra-html.ts'),
  '// SAMODEJNO ZGRAJENO s scripts/zgradi-igro.js – ne urejaj ročno\nconst igraHtml: string = ' + JSON.stringify(html) + ';\nexport default igraHtml;\n'
);

console.log(`Igra zgrajena: ${(html.length / 1e6).toFixed(2)} MB · baza: ${url || '(ni nastavljena)'}`);
