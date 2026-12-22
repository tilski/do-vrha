// Izbira vprašanj, kot je veljala do 22. 12. 2026 – samo še za zapis zgodovine v tabelo dnevi (scripts/nacrt.mjs).
function hash(s){let h=2166136261;for(const ch of s){h^=ch.charCodeAt(0);h=Math.imul(h,16777619);}return h>>>0;}
function rng(seed){return()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}
function pickCats(date,cats){
  const r=rng(hash('dovrha-'+date)); const a=cats.slice(); for(let i=a.length-1;i>0;i--){const j=Math.floor(r()*(i+1));[a[i],a[j]]=[a[j],a[i]];}
  // 4 kategorije o Sloveniji + 4 o svetu, največ 2 iz istega področja
  const out=[],cnt={},obs=[0,0]; for(const c of a){ if(out.length>=8) break; const k=c.g; if(obs[c.s]>=4||(cnt[k]||0)>=2) continue; cnt[k]=(cnt[k]||0)+1; obs[c.s]++; out.push(c); }
  return out;
}
// Od NOVO naprej: vprašanje se ne ponovi prej kot v 100 dneh (ko zmanjka svežih, vzame najdlje neuporabljena),
// največ 1 vprašanje iz iste kategorije na dan, 4 o Sloveniji + 4 o svetu. Dnevi pred NOVO ostanejo, kot so bili.
const NOVO='2026-11-25';
// Od NOVO2 naprej šteje tudi vprašanja z dni pred NOVO (od začetka igre), da se ne ponovijo prezgodaj.
// Dnevi pred NOVO2 ostanejo, kot so bili.
const ZACETEK='2026-11-13', NOVO2='2026-12-02';
function pickDay(date,cats){
  if(date<NOVO) return pickCats(date,cats);
  const d0=Date.parse(NOVO), dn=Math.round((Date.parse(date)-d0)/864e5);
  const zadnjic=new Map(); let out=[];
  for(let i=0;i<=dn;i++){
    const d=new Date(d0+i*864e5).toISOString().slice(0,10);
    if(d===NOVO2) for(let t=Date.parse(ZACETEK);t<d0;t+=864e5){ const i0=Math.round((t-d0)/864e5);
      for(const c of pickCats(new Date(t).toISOString().slice(0,10),cats)) if(!zadnjic.has(c.id)||zadnjic.get(c.id)<i0) zadnjic.set(c.id,i0); }
    const r=rng(hash('dovrha-'+d)); const a=cats.slice();
    for(let x=a.length-1;x>0;x--){const j=Math.floor(r()*(x+1));[a[x],a[j]]=[a[j],a[x]];}
    const svezi=[],rezerva=[];
    for(const c of a){ const z=zadnjic.get(c.id); (z===undefined||i-z>100?svezi:rezerva).push(c); }
    if(rezerva.length) rezerva.sort((p,q)=>zadnjic.get(p.id)-zadnjic.get(q.id));
    out=[]; const cnt={},obs=[0,0];
    for(const c of svezi.concat(rezerva)){
      if(out.length>=8) break;
      if(obs[c.s]>=4||cnt[c.g]) continue;
      cnt[c.g]=1; obs[c.s]++; out.push(c);
    }
    for(const c of out) zadnjic.set(c.id,i);
  }
  return out;
}
export {pickDay,ZACETEK};
