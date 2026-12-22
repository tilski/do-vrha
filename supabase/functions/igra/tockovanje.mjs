// Točkovanje – en vir za strežnik (funkcija igra) in prikaz v igri (npm run igra ga vstavi v igra/src.html).
export const MODES = [
  {id:'polz', name:'Polž',          e:'🐌', c:'#a1887f', min:0.18},
  {id:'poh',  name:'Pohodnik',      e:'🚶', c:'#5c8d4e', min:0.10},
  {id:'plan', name:'Planinec',      e:'🥾', c:'#2f7fbf', min:0.06},
  {id:'tek',  name:'Gorski tekač',  e:'🏃', c:'#00a69c', min:0.03},
  {id:'alp',  name:'Alpinist',      e:'🧗', c:'#7b4fd6', min:0.015},
  {id:'koz',  name:'Kozorog',       e:'🐐', c:'#e07a1f', min:0.005},
  {id:'heli', name:'Helikopter GRS',e:'🚁', c:'#e0312d', min:0},
];
// GAIN_F: vrh (1849 m) naj doseže ~1 % iger – simulacija 4.–22. 12. 2026 (357 iger) s hitrostjo ×1,0–×1,2
export const GAIN_F=0.91;
export const gainFor=share=>{ const t=Math.max(0,Math.min(1,Math.log(0.45/Math.max(share,1e-4))/Math.log(0.45/0.002))); return Math.round((5+335*Math.pow(t,1.25))*GAIN_F); };
MODES.forEach((m,i)=>{ m.hi=gainFor(m.min||0.002); m.lo=i?MODES[i-1].hi+1:1; m.vm=m.hi; });
export const modeFor=vm=>MODES.find(m=>vm<=m.hi)||MODES[MODES.length-1];
export const PRE=5, DUR=25, MAX_HELI=2;
// hitrost samo doda: takoj ×1,2, na koncu ×1,0
export const hitrostFor=sek=>Math.round((1.2-0.2*Math.min(1,Math.max(0,sek)/DUR))*100)/100;
