// Izbor vprašanj za en dan: 4 o Sloveniji + 4 o svetu, vsako iz druge kategorije.
// Nikoli že uporabljeno in nikoli skoraj enako uporabljenemu (delež skupnih odgovorov ≥ ISTO).
// Sorodna vprašanja (≥ SORODNO) so vsaj RAZMIK dni narazen. Ko zmanjka slovenskih, dopolni s svetovnimi.
export const ISTO=0.6, SORODNO=0.4, RAZMIK=30;
function hash(s){let h=2166136261;for(const c of s){h^=c.charCodeAt(0);h=Math.imul(h,16777619);}return h>>>0;}
function rng(seed){return()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
/** vpr: [{id, g, s(0 slo|1 svet)}], uporabljena: Map(id→datum), podobna: [{a,b,delez}] → [id × 8] (manj, če jih res zmanjka) */
export function izberiDan(datum,vpr,uporabljena,podobna,seme=''){
  const sos=new Map(); for(const p of podobna){ for(const [x,y] of [[p.a,p.b],[p.b,p.a]]){ if(!sos.has(x)) sos.set(x,[]); sos.get(x).push([y,p.delez]); } }
  const r=rng(hash('dovrha-'+seme+datum)); const a=vpr.filter(v=>!uporabljena.has(v.id)); for(let i=a.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]];}
  const T=Date.parse(datum), out=[], kat=new Set();
  const prosto=(v,strogo)=>!(sos.get(v.id)||[]).some(([y,d])=>{ if(out.some(o=>o.id===y)) return true; const u=uporabljena.get(y); if(!u) return false;
    return d>=ISTO||(strogo&&d>=SORODNO&&Math.abs(T-Date.parse(u))/864e5<RAZMIK); });
  const vzemi=(cilj,s,strogo,razlicne)=>{ for(const v of a){ if(out.length>=cilj) return; if((s!==null&&v.s!==s)||out.includes(v)||(razlicne&&kat.has(v.g))||!prosto(v,strogo)) continue; out.push(v); kat.add(v.g); } };
  vzemi(4,0,true,true); vzemi(4,0,false,true);
  const slo=out.length; vzemi(slo+4,1,true,true); vzemi(8,1,true,true); vzemi(8,1,false,true); vzemi(8,null,false,false);
  for(let i=out.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[out[i],out[j]]=[out[j],out[i]];}
  return out.map(v=>v.id);
}
/** Delež skupnih odgovorov za vse pare ≥ SORODNO. odg: Map(id→[odgovor]) */
export function izracunajPodobna(odg){
  const N=w=>String(w).toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g,''); const S=[...odg].map(([id,l])=>[id,new Set(l.map(N).filter(Boolean))]).sort((x,y)=>x[0]<y[0]?-1:1);
  const kje=new Map(); S.forEach(([,set],i)=>set.forEach(k=>{ if(!kje.has(k)) kje.set(k,[]); kje.get(k).push(i); }));
  const out=[]; S.forEach(([a,set],i)=>{ const n=new Map(); set.forEach(k=>kje.get(k).forEach(j=>{ if(j>i) n.set(j,(n.get(j)||0)+1); }));
    n.forEach((c,j)=>{ const d=c/Math.min(set.size,S[j][1].size); if(d>=SORODNO) out.push({a,b:S[j][0],delez:Math.round(d*1000)/1000}); }); });
  return out;
}
