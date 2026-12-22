// 3D človeček (planinca na vrhu in lik na poti)
// o (neobvezno, za skine): lasje (barva namesto čelade), cevlji, majicaTex/hlaceTex (vzorec), kratke {nogavice} = kratke hlače, kratkiRokavi
function person(shirt,helmet,pants,o={}){ const M=c=>new THREE.MeshStandardMaterial({color:c,roughness:.75});
  const skin=M(0xf1c7a3), sh=M(o.majicaTex?0xffffff:shirt), pt=M(o.hlaceTex?0xffffff:pants), hm=o.lasje!=null?new THREE.MeshStandardMaterial({color:o.lasje,roughness:1}):new THREE.MeshStandardMaterial({color:helmet,roughness:.35,metalness:.1}), bt=M(o.cevlji!=null?o.cevlji:0x4a3426);
  if(o.majicaTex) sh.map=o.majicaTex; if(o.hlaceTex) pt.map=o.hlaceTex;
  const g=new THREE.Group(); const hips=new THREE.Group(); hips.position.y=0.92; g.add(hips);
  const legs=[]; [-0.11,0.11].forEach(x=>{ const L=new THREE.Group(); L.position.set(x,0,0); const leg=new THREE.Mesh(new THREE.CapsuleGeometry(0.085,0.62,4,10),o.kratke?skin:pt); leg.position.y=-0.43; const boot=new THREE.Mesh(new THREE.BoxGeometry(0.15,0.12,0.27),bt); boot.position.set(0,-0.86,0.05); L.add(leg,boot);
    if(o.kratke){ const k=new THREE.Mesh(new THREE.CylinderGeometry(0.1,0.1,0.3,12),pt); k.position.y=-0.16; const n=new THREE.Mesh(new THREE.CylinderGeometry(0.092,0.088,0.4,12),M(o.kratke.nogavice)); n.position.y=-0.6; L.add(k,n); } hips.add(L); legs.push(L); });
  const butt=new THREE.Mesh(new THREE.SphereGeometry(0.17,18,14),pt); butt.scale.set(1.25,0.85,0.85); butt.position.set(0,0.02,-0.08); hips.add(butt);
  const up=new THREE.Group(); hips.add(up);
  const torso=new THREE.Mesh(new THREE.CapsuleGeometry(0.17,0.4,6,14),sh); torso.position.y=0.36; torso.scale.set(1.12,1,0.8);
  const head=new THREE.Mesh(new THREE.SphereGeometry(0.12,20,16),skin); head.position.y=0.84;
  const helm=new THREE.Mesh(new THREE.SphereGeometry(0.135,20,12,0,Math.PI*2,0,Math.PI/2),hm); helm.position.y=0.86; if(o.lasje!=null){ helm.scale.set(0.95,0.75,0.97); helm.position.set(0,0.875,-0.008); }
  const eyeM=M(0x222222); [-0.045,0.045].forEach(x=>{ const e=new THREE.Mesh(new THREE.SphereGeometry(0.016,8,6),eyeM); e.position.set(x,0.86,0.11); up.add(e); });
  up.add(torso,head,helm);
  const arms=[]; [-0.25,0.25].forEach(x=>{ const A=new THREE.Group(); A.position.set(x,0.58,0); const arm=new THREE.Mesh(new THREE.CapsuleGeometry(0.058,0.42,4,8),o.kratkiRokavi?skin:sh); arm.position.y=-0.25; const hand=new THREE.Mesh(new THREE.SphereGeometry(0.06,10,8),skin); hand.position.y=-0.52; A.add(arm,hand);
    if(o.kratkiRokavi){ const r=new THREE.Mesh(new THREE.CylinderGeometry(0.075,0.07,0.2,10),sh); r.position.y=-0.08; A.add(r); } up.add(A); arms.push(A); });
  g.traverse(o=>{ if(o.isMesh){o.castShadow=true;o.receiveShadow=true;} });
  return {g,hips,up,legs,arms,butt,head,helm,torso}; }
