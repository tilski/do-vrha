// Statistika dneva: igre, povprečje, lestvica, uspešnost po vprašanjih (potrebuje service role ključ iz .env).
//   npm run statistika             danes
//   npm run statistika -- 2026-12-03

const env=require('./env')();
const U=env.EXPO_PUBLIC_SUPABASE_URL.replace(/\/$/,''),K=env.SUPABASE_SERVICE_ROLE_KEY;
const h={apikey:K,...(K.startsWith('sb_')?{}:{Authorization:'Bearer '+K})};
const get=async q=>{const r=await fetch(U+'/rest/v1/'+q,{headers:h});if(!r.ok)throw new Error(await r.text());return r.json();};
(async()=>{
 const D=process.argv[2]||new Date().toLocaleDateString('sv-SE',{timeZone:'Europe/Ljubljana'});
 const g=await get(`igre?datum=eq.${D}&select=uid,vm,odgovori,koncano,podrobnosti,posodobljeno&order=posodobljeno`);
 const ids=Object.keys((g.find(x=>x.podrobnosti&&Object.keys(x.podrobnosti).length>=8)||{}).podrobnosti||{});
 const vpr=await get(`vprasanja?id=in.(${ids.join(',')})&select=id,vprasanje`);
 const imena=await get(`profili?select=uid,vzdevek&uid=in.(${g.map(x=>x.uid).join(',')})`);
 const ime=u=>(imena.find(p=>p.uid===u)||{}).vzdevek||'–';
 const k=g.filter(x=>x.koncano), vm=k.map(x=>x.vm).sort((a,b)=>a-b);
 console.log(`${g.length} iger, ${k.length} končanih · povprečje ${Math.round(vm.reduce((a,b)=>a+b,0)/vm.length)} m · mediana ${vm[vm.length>>1]} · max ${vm.at(-1)} · na vrhu (≥1849): ${vm.filter(v=>v>=1849).length}`);
 const ure={};g.forEach(x=>{const u=new Date(x.posodobljeno).toLocaleString('sv-SE',{timeZone:'Europe/Ljubljana'}).slice(11,13);ure[u]=(ure[u]||0)+1});console.log('po urah:',Object.entries(ure).sort().map(([u,n])=>u+'h:'+n).join(' '));
 console.log('\nLestvica:');[...k].sort((a,b)=>b.vm-a.vm).slice(0,10).forEach((x,i)=>console.log(` ${i+1}. ${x.vm} m  ${ime(x.uid)}  heli:${Object.values(x.podrobnosti||{}).filter(p=>p.mode==='heli').length}`));
 console.log('\nVprašanja:');
 for(const id of ids){const q=vpr.find(v=>v.id===id);const s=g.filter(x=>x.podrobnosti&&x.podrobnosti[id]);const ok=s.filter(x=>x.odgovori[id]);const m=ok.map(x=>x.podrobnosti[id].vm);
  const cnt={};ok.forEach(x=>cnt[x.odgovori[id]]=(cnt[x.odgovori[id]]||0)+1);const top=Object.entries(cnt).sort((a,b)=>b[1]-a[1]).slice(0,3).map(([a,c])=>a+' '+c+'×').join(', ');
  console.log(` ${q.vprasanje.padEnd(40)} pravilno ${ok.length}/${s.length} (${Math.round(100*ok.length/s.length)}%) · povp. ${Math.round(m.reduce((a,b)=>a+b,0)/(m.length||1))} m · različnih ${Object.keys(cnt).length} · ${top}`);}
})();
