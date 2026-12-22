// Jedro »Kepe«: preveri vnos in poda kepo. Čas, srca in vrstni red vodi baza (supabase/kepa.sql).
import { prep, match, suggest, norm } from '../igra/iskanje.mjs';
import { ocenaFor, Napaka, danesLj } from '../igra/jedro.mjs';
export { Napaka };

// redkejši odgovor hitreje napolni merilnik za dodatno srce (100 = srce)
export const tockeFor=d=>d<=0.012?25:d<=0.02?18:d<=0.03?12:d<=0.045?7:3;

export function ustvariKepo({db}){
  const ok=({data,error})=>{ if(error) throw new Error(error.message); return data; };
  const vse=async q=>{ const out=[]; for(let od=0;;od+=1000){ const d=ok(await q().range(od,od+999)); out.push(...d); if(d.length<1000) return out; } };
  const seznami=new Map();
  async function seznam(id){
    const s=seznami.get(id); if(s&&Date.now()-s.cas<600000) return s.cat;
    const [q,o,r]=await Promise.all([db.from('vprasanja').select('id,kategorija_id,odstrani').eq('id',id).maybeSingle().then(ok),
      vse(()=>db.from('odgovori').select('odgovor,sopomenke,potrjeno').eq('vprasanje_id',id).order('rang').order('id')), vse(()=>db.from('redkost').select('odgovor,delez').eq('vprasanje_id',id).order('odgovor'))]);
    const dl=new Map(r.map(x=>[x.odgovor,x.delez])), cat={id,g:q.kategorija_id,strip:q.odstrani||[],ans:o.map(x=>({o:x.odgovor,s:x.sopomenke,n:x.potrjeno===false?1:0,d:dl.get(x.odgovor)}))};
    prep(cat); seznami.set(id,{cas:Date.now(),cat}); return cat;
  }
  return async function obdelaj(uid,telo){
    const koda=String(telo.koda||'').toUpperCase(), runda=telo.runda; if(!/^[A-Z]{4}$/.test(koda)||!Number.isInteger(runda)) throw new Napaka('soba');
    const vnos=String(telo.vnos||'').replace(/\s+/g,' ').trim().slice(0,60); if(!norm(vnos)) return {stanje:'zavrnjeno'};
    const s=ok(await db.from('kepa_sobe').select('stanje,runda,na_vrsti,vprasanje_id').eq('koda',koda).maybeSingle());
    if(!s) throw new Napaka('ni_sobe',404);
    if(s.stanje!=='igra'||s.runda!==runda||s.na_vrsti!==uid) return {stanje:'prepozno'};
    const cat=await seznam(s.vprasanje_id); let it=match(cat,vnos);
    if(!it){ const sg=suggest(cat,vnos); if(sg&&telo.potrdi) it=sg; else if(sg&&!telo.brezPredloga) return {stanje:'predlog',predlog:sg.canon}; }
    if(!it){ // AI tu ne presoja (kepa ne čaka); vnos pregleda nočni pregled zgrešenih
      const {error}=await db.from('zgreseni').insert({vprasanje_id:cat.id,vnos,datum:danesLj(),uid}); if(error) console.error('zgreseni',error.message);
      return {stanje:'zavrnjeno'}; }
    const d=ocenaFor(it), tocke=tockeFor(d);
    return {stanje:ok(await db.rpc('kepa_odgovor',{p_uid:uid,p_koda:koda,p_runda:runda,p_odg:it.canon,p_tocke:tocke,p_delez:d})),odgovor:it.canon,tocke};
  };
}
