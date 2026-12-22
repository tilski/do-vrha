// Jedro dnevne igre. Brskalnik dobi eno vprašanje naenkrat in rezultat – nikoli seznama odgovorov ali redkosti.
// Isto kodo poganjata Supabase (index.ts) in razvojni strežnik (scripts/dev.mjs).
import { prep, match, suggest, norm } from './iskanje.mjs';
import { MODES, gainFor, modeFor, hitrostFor, PRE, DUR, MAX_HELI } from './tockovanje.mjs';
import { izberiDan } from './izbor.mjs';

const REZERVA=1500; // ms za pot po omrežju ob izteku časa
const ZAMIK=400;    // ms, ki jih igralcu ne štejemo pri hitrosti (omrežje)
const PRIOR_MIN=0.012, K_IGR=15;
// ocena AI → dejanski delež (izmerjeno 1.–2. 12. 2026)
const KAL=[[0.15,0.097],[0.08,0.056],[0.04,0.036],[0.01,0.025],[0.003,0.023],[0.0015,0.016],[0,0.0073]];
export const ocenaFor=it=>it.d?KAL.find(([od])=>it.d>=od)[1]:Math.max(it.base,PRIOR_MIN);

export class Napaka extends Error{ constructor(koda,status=400){ super(koda); this.status=status; } }
const ok=({data,error})=>{ if(error) throw new Error(error.message); return data; };
const lj=(d,o)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Ljubljana',...o}).format(d);
export const danesLj=(zdaj=new Date())=>lj(zdaj,{year:'numeric',month:'2-digit',day:'2-digit'});

async function vse(q){ const out=[]; for(let od=0;;od+=1000){ const d=ok(await q().range(od,od+999)); out.push(...d); if(d.length<1000) return out; } }

export function ustvariJedro({db,presodiAI}){
  const dnevi=new Map(), seznami=new Map();
  async function dan(datum){
    if(dnevi.has(datum)) return dnevi.get(datum);
    const beri=async()=>ok(await db.from('dnevi').select('mesto,vprasanje_id').eq('datum',datum).order('mesto'));
    let r=await beri();
    if(r.length<8&&datum===danesLj()){ // razpored manjka → izberi zdaj (pravila so ista kot pri npm run nacrt)
      const [v,u,p]=await Promise.all([vse(()=>db.from('vprasanja').select('id,kategorija_id,slovenija').eq('aktivno',true).order('vrstni_red').order('id')),
        vse(()=>db.from('dnevi').select('datum,vprasanje_id').order('datum').order('mesto')), vse(()=>db.from('podobna').select('a,b,delez').order('a').order('b'))]);
      const ids=izberiDan(datum,v.map(x=>({id:x.id,g:x.kategorija_id,s:x.slovenija?0:1})),new Map(u.map(x=>[x.vprasanje_id,x.datum])),p);
      if(ids.length===8&&!r.length){ const {error}=await db.from('dnevi').insert(ids.map((id,i)=>({datum,mesto:i+1,vprasanje_id:id}))); if(error) console.error('razpored',error.message); }
      r=await beri();
    }
    if(r.length!==8) throw new Napaka('ni_vprasanj',503);
    const v=ok(await db.from('vprasanja').select('id,kategorija_id,vprasanje,namig,slovenija,odstrani').in('id',r.map(x=>x.vprasanje_id)));
    const out=r.map(x=>{ const q=v.find(y=>y.id===x.vprasanje_id); return {id:q.id,g:q.kategorija_id,s:q.slovenija?0:1,t:q.vprasanje,h:q.namig,strip:q.odstrani||[]}; });
    dnevi.set(datum,out); return out;
  }
  async function seznam(c,svez=false){
    const s=seznami.get(c.id); if(s&&!svez&&Date.now()-s.cas<60000) return s.cat;
    const [o,r]=await Promise.all([vse(()=>db.from('odgovori').select('odgovor,sopomenke,potrjeno').eq('vprasanje_id',c.id).order('rang').order('id')),
      vse(()=>db.from('redkost').select('odgovor,delez').eq('vprasanje_id',c.id).order('odgovor'))]);
    const dl=new Map(r.map(x=>[x.odgovor,x.delez]));
    const cat={...c,ans:o.map(x=>({o:x.odgovor,s:x.sopomenke,n:x.potrjeno===false?1:0,d:dl.get(x.odgovor)}))}; prep(cat);
    seznami.set(c.id,{cas:Date.now(),cat}); return cat;
  }
  const mojaIgra=async(uid,datum)=>ok(await db.from('igre').select('vm,odgovori,podrobnosti,koncano,sumljivo').eq('datum',datum).eq('uid',uid).maybeSingle());
  const preteklo=async(uid,datum,id)=>ok(await db.rpc('zacni_vprasanje_za',{p_uid:uid,p_datum:datum,p_vpr:id}));
  const javno=(c,g)=>{ const p=g.podrobnosti[c.id]; return {cat:c.id,t:c.t,s:c.s,ans:(g.odgovori||{})[c.id]||null,vm:p.vm||0,mode:p.mode||null,share:p.share||0,osnova:p.osnova||0,hitrost:p.hitrost||1,prvi:!!p.prvi,omejeno:!!p.omejeno}; };

  // igra, začeta pred polnočjo, se lahko konča do 1. ure
  async function preveriDatum(uid,d){
    const danes=danesLj(); if(d===danes) return d;
    const vceraj=danesLj(new Date(Date.now()-864e5));
    if(d===vceraj&&+lj(new Date(),{hour:'2-digit',hour12:false}).slice(0,2)<1){ const {count}=await db.from('zacetki').select('uid',{count:'exact',head:true}).eq('datum',d).eq('uid',uid); if(count) return d; }
    throw new Napaka('nov_dan',409);
  }

  async function shrani(uid,datum,c,D,odg,pod){
    const g=ok(await db.rpc('zapisi_odgovor',{p_uid:uid,p_datum:datum,p_vpr:c.id,p_odg:odg,p_pod:pod}));
    return {stanje:'sprejeto',rezultat:javno(c,g),vm:g.vm,koncano:g.koncano,mesto:D.indexOf(c)};
  }

  return async function obdelaj(uid,telo){
    const datum=await preveriDatum(uid,String(telo.datum||'')); const D=await dan(datum); const g=await mojaIgra(uid,datum); const pod=(g&&g.podrobnosti)||{};
    const i=D.findIndex(c=>!pod[c.id]);
    if(telo.dejanje==='stanje') return {datum,i:i<0?8:i,vm:g?g.vm:0,koncano:!!(g&&g.koncano),sumljivo:!!(g&&g.koncano&&g.sumljivo),res:D.filter(c=>pod[c.id]).map(c=>javno(c,g))};
    const m=telo.mesto; if(!Number.isInteger(m)||m<0||m>7) throw new Napaka('mesto');
    const c=D[m];
    if(pod[c.id]) return {stanje:'sprejeto',rezultat:javno(c,g),vm:g.vm,koncano:g.koncano,mesto:m}; // ponovljena zahteva
    if(m!==i) throw new Napaka('vrstni_red',409);

    if(telo.dejanje==='vprasanje') return {mesto:m,id:c.id,s:c.s,t:c.t,h:c.h,preteklo:await preteklo(uid,datum,c.id)};

    // odgovor ali iztek: vprašanje mora biti prej odprto
    const {count}=await db.from('zacetki').select('uid',{count:'exact',head:true}).eq('datum',datum).eq('uid',uid).eq('vprasanje_id',c.id);
    if(!count) throw new Napaka('ni_odprto',409);
    const el=await preteklo(uid,datum,c.id), konec=(PRE+DUR)*1000;
    const megla=()=>shrani(uid,datum,c,D,null,{vm:0,mode:null,share:0});
    if(telo.dejanje==='iztek') return el>=konec-1000?megla():{stanje:'tece',preteklo:el};
    if(telo.dejanje!=='odgovor') throw new Napaka('dejanje');
    if(el>konec+REZERVA) return megla();

    const vnos=String(telo.vnos||'').replace(/\s+/g,' ').trim().slice(0,60); if(!norm(vnos)) return {stanje:'zavrnjeno',razlog:'prazno',preteklo:el};
    let cat=await seznam(c), it=match(cat,vnos);
    if(!it){ const sg=suggest(cat,vnos);
      if(sg&&telo.potrdi) it=sg; else if(sg&&!telo.brezPredloga) return {stanje:'predlog',predlog:sg.canon,preteklo:el}; }
    if(!it){ const r=await presodiAI({uid,vid:c.id,vnos}).catch(e=>{ console.error('AI',String(e)); return null; });
      if(r&&r.stanje==='sprejeto'&&r.odgovor){ cat=await seznam(c,true); it=cat.items.find(x=>x.canon===r.odgovor)||null; }
      if(!it){ const {error}=await db.from('zgreseni').insert({vprasanje_id:c.id,vnos,datum,uid}); if(error) console.error('zgreseni',error.message);
        return {stanje:'zavrnjeno',razlog:r&&r.stanje==='zavrnjeno'?'ne_spada':'ni_na_seznamu',preteklo:await preteklo(uid,datum,c.id)}; } }

    await signali(uid,datum,c.id,telo.signali,vnos);
    const n=ok(await db.rpc('stej_odgovor',{p_uid:uid,p_datum:datum,p_vpr:c.id,p_odg:it.canon}))[0]; const cc=Number(n.c), t=Number(n.t);
    const share=(cc+K_IGR*ocenaFor(it))/(t+K_IGR), osnova=gainFor(share), hitrost=hitrostFor((el-ZAMIK)/1000-PRE);
    let vm=Math.max(1,Math.round(osnova*hitrost)), mode=modeFor(vm), omejeno=false;
    if(mode.id==='heli'&&Object.values(pod).filter(p=>p.mode==='heli').length>=MAX_HELI){ mode=MODES.find(x=>x.id==='koz'); vm=mode.hi; omejeno=true; }
    return shrani(uid,datum,c,D,it.canon,{vm,mode:mode.id,share,osnova,hitrost,prvi:cc===0,omejeno});
  };

  // Očiten bot: skripta v brskalniku ali vsaj 3 odgovori brez človeškega tipkanja na računalniku.
  // Telefoni (predlogi tipkovnice, narekovanje) se zaradi tega ne označijo. Igra teče naprej, le na lestvico ne pride.
  async function signali(uid,datum,vid,s,vnos){
    if(!s||typeof s!=='object') s={manjka:true};
    const st=k=>Number.isFinite(+s[k])?+s[k]:0, p={tipke:st('tipke'),cas:st('cas'),prva:st('prva'),prilepi:st('prilepi'),dotik:!!s.dotik,avto:!!s.avto,agent:!!s.agent,manjka:!!s.manjka,skrito:st('skrito')};
    const dolg=[...vnos].length;
    const razlog=p.agent?'agent':p.avto?'avtomatizacija':p.manjka?'brez_signalov':p.dotik?null:dolg>=4&&p.tipke<Math.min(3,dolg)?'brez_tipkanja':dolg>=6&&p.tipke>=dolg&&p.cas<dolg*14?'prehitro':null;
    try{ ok(await db.from('signali').upsert({datum,uid,vprasanje_id:vid,podatki:p,razlog}));
      if(!razlog) return; const r=ok(await db.from('signali').select('razlog').eq('datum',datum).eq('uid',uid).not('razlog','is',null));
      if(r.some(x=>x.razlog==='agent'||x.razlog==='avtomatizacija')||r.length>=3){ ok(await db.from('igre').upsert({datum,uid,sumljivo:true},{onConflict:'datum,uid'})); }
    }catch(e){ console.error('signali',String(e)); }
  }
}
