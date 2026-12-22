// npm run test:brskalnik – odigra celo igro v pravem Chromu (računalnik + telefon) na razvojnem okolju (npm run dev mora teči).
// Posnetki: .dev/posnetki/. Ne uporabljaj na dovrha.top.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const URL_ = 'http://localhost:8765/', mapa = '.dev/posnetki'; fs.mkdirSync(mapa, { recursive: true });
const vir = await (await import('./dev.mjs')).podatki(false); const spi = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; ; i++) { try { if ((await fetch(URL_)).ok) break; } catch {} if (i > 60) { console.log('✕ razvojni strežnik ne teče – poženi npm run dev'); process.exit(1); } await spi(250); }
const iphone = `(()=>{let H=0;const L={},v={get height(){return H||innerHeight},get width(){return innerWidth},offsetTop:0,offsetLeft:0,scale:1,addEventListener:(k,f)=>(L[k]??=[]).push(f),removeEventListener(){}};Object.defineProperty(window,'visualViewport',{value:v,configurable:true});const ih=Object.getOwnPropertyDescriptor(window,'innerHeight');let I=804;Object.defineProperty(window,'innerHeight',{get:()=>I||ih.get.call(window),configurable:true});window._ih=h=>{I=h};window._tip=(h,o)=>{H=h||0;v.offsetTop=o||0;for(const k of ['resize','scroll'])(L[k]||[]).forEach(f=>f());}})()`;
async function igraj(ime, port, mobi) {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'dovrha-')), nap = [], log = [];
  const ch = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${port}`, '--use-angle=metal', '--window-size=1300,820', `--user-data-dir=${prof}`, 'about:blank'], { stdio: 'ignore' });
  let ws; for (let i = 0; i < 60 && !ws; i++) { try { const p = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page'); ws = new WebSocket(p.webSocketDebuggerUrl); } catch { await spi(200); } }
  await new Promise((r) => (ws.onopen = r)); let id = 0; const cak = new Map();
  const cmd = (method, params = {}) => new Promise((r) => { cak.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { cak.get(d.id)?.(d.result); cak.delete(d.id); }
    if (d.method === 'Runtime.exceptionThrown') nap.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    if (d.method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'log'].includes(d.params.type)) log.push(d.params.args.map((a) => a.value ?? a.description).join(' '));
    if (d.method === 'Page.javascriptDialogOpening') { nap.push('okno: ' + d.params.message); cmd('Page.handleJavaScriptDialog', { accept: true }); } };
  const js = async (e) => { const r = await cmd('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails) nap.push('eval: ' + e.slice(0, 60)); return r?.result?.value; };
  const slika = async (n) => { let r; for (let z = 0; z < 4 && !r?.data; z++) r = await Promise.race([cmd('Page.captureScreenshot', { format: 'jpeg', quality: 80 }), spi(4000)]); /* osvežitev strani med slikanjem posnetek izgubi */ if (!r?.data) { nap.push('ni posnetka ' + n); return; } fs.writeFileSync(`${mapa}/${ime}-${n}.jpg`, Buffer.from(r.data, 'base64')); };
  const cakaj = async (e, ms, kaj) => { for (let t = Date.now(); Date.now() - t < ms;) { if (await js(e)) return true; await spi(100); } nap.push('predolgo: ' + kaj); return false; };
  const el = (i) => `document.getElementById('${i}')`, tipka = async (k) => { const e = k === 'Enter' ? { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' } : { key: k, text: k }; await cmd('Input.dispatchKeyEvent', { type: 'keyDown', ...e }); await cmd('Input.dispatchKeyEvent', { type: 'keyUp', ...e, text: undefined }); };
  const pisi = async (s) => { for (const c of s) { await tipka(c); await spi(35); } };
  await cmd('Runtime.enable'); await cmd('Page.enable'); await cmd('Emulation.setFocusEmulationEnabled', { enabled: true }); if (mobi) { await cmd('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await cmd('Emulation.setTouchEmulationEnabled', { enabled: true }); await cmd('Page.addScriptToEvaluateOnNewDocument', { source: iphone }); }
  await cmd('Page.navigate', { url: URL_ }); await cakaj(`!document.getElementById('loading')`, 15000, 'nalaganje'); await spi(1200); if (mobi) { await js(`_ih(0)`); await spi(500); const d = await js(`document.getElementById('gl').getBoundingClientRect().bottom`); if (d < 844) nap.push('platno ne sega do dna: ' + d); } await slika('0-zacetek');
  await js(`${el('startBtn')}.click()`);
  for (let m = 0; m < 8; m++) {
    if (!await cakaj(`${el('qNum')}.textContent==='${m + 1} / 8'&&${el('qChip')}.textContent!=='…'`, 9000, 'vprašanje ' + (m + 1))) break;
    const t = await js(`${el('qTitle')}.textContent`), v = vir.vprasanja.find((x) => x.vprasanje === t); if (!v) { nap.push('neznano vprašanje ' + t); break; }
    const o = vir.odgovori.filter((x) => x.vprasanje_id === v.id).sort((a, b) => a.rang - b.rang); await spi(mobi ? 250 : 120);
    if (m === 0) { if (mobi) { await js(`_tip(400,290)`); await spi(1500); await slika('1-tipkovnica');
        const n = JSON.parse(await js(`JSON.stringify(['qTitle','ringT','ans','msg'].map(i=>{const b=document.getElementById(i).getBoundingClientRect();return [i,Math.round(b.top),Math.round(b.bottom)]}))`)); if (n.some(([, z, s]) => z < 290 || s > 690)) nap.push('pod tipkovnico ali čez rob: ' + JSON.stringify(n)); if (n[0][2] > n[2][1] || n[2][1] - n[0][2] > 90) nap.push('vprašanje ni tik nad vnosom ' + JSON.stringify(n)); 
        const lik = async (kje, od, do_) => { const q = JSON.parse(await js(`JSON.stringify((()=>{const g=document.getElementById('gl').getBoundingClientRect(),c=document.getElementById('climber').getBoundingClientRect(),k=document.getElementById('qCard').getBoundingClientRect();return {dno:g.bottom,vis:g.height,lab:parseFloat(document.getElementById('labels').style.height)||g.height,oz:c.top,noge:c.bottom+45,kart:k.top}})())`)); if (q.dno < do_ || Math.abs(q.vis - q.lab) > 1 || q.oz < od || q.noge > q.kart) nap.push(kje + ' lik ali platno: ' + JSON.stringify(q)); };
        await lik('tipkovnica z zamikom', 290, 690); await js(`_ih(400);_tip(400,0)`); await spi(1500); await lik('tipkovnica brez zamika', 0, 400); await slika('1-tipkovnica-b');
        await js(`_ih(0);_tip()`); await spi(1200); if (await js(`document.body.classList.contains('tipkam')`)) nap.push('po zaprti tipkovnici ostane višinomer skrit'); await slika('1-zaprta'); }
      await pisi('qwxyz bla'); await tipka('Enter'); await cakaj(`${el('msg')}.classList.contains('err')`, 6000, 'zavrnitev'); await slika('1-zavrnjeno'); }
    if (m === 3 && !mobi) { await cakaj(`${el('ringT')}.textContent==='3'`, 32000, 'napetost'); await slika('4-napetost'); await cakaj(`!${el('done')}.classList.contains('hidden')`, 9000, 'megla'); await slika('4-megla'); }
    else { await js(`${el('ans')}.select()`); await pisi(o[[0, 6, 14, 3, 25, 2, 18, 9][m]].odgovor); await tipka('Enter'); if (!await cakaj(`!${el('done')}.classList.contains('hidden')`, 8000, 'rezultat ' + (m + 1))) break; { // kolo rangov: prvič se zavrti do konca, potem ga klik preskoči
        if (m === 0) { await spi(900); await slika('2-kolo'); if (!await js(`document.body.classList.contains('vrti')&&getComputedStyle(document.querySelector('.gain.po')).opacity<.5`)) nap.push('kolo ne skrije metrov'); }
        else { await spi(420); await js(`${el('nextBtn')}.click()`); if (await js(`${el('done')}.classList.contains('hidden')`)) nap.push('preskok kolesa je skočil naprej'); }
        await cakaj(`!document.body.classList.contains('vrti')`, 5000, 'kolo ' + (m + 1)); await spi(420); const zad = await js(`(()=>{const z=${el('zadetek')},a=${el('trak')}.getBoundingClientRect(),b=${el('kolo')}.getBoundingClientRect();return Math.abs(a.left+z.offsetLeft+z.offsetWidth/2-b.left-b.width/2)<3&&${el('zadetek')}.querySelector('b').textContent===document.querySelector('.big .po').textContent})()`); if (!zad) nap.push('kolo ni na pravem rangu ' + (m + 1)); }
      if (m < 2) { await spi(1100); await slika(`${m + 2}-rezultat`); } }
    if (m === 5) { await cmd('Page.reload'); await cakaj(`!document.getElementById('loading')`, 15000, 'osvežitev'); await spi(600); const b = await js(`${el('startTxt')}.textContent`); if (b !== 'Nadaljuj vzpon') nap.push('po osvežitvi: ' + b); await js(`${el('startBtn')}.click()`); }
    else { await spi(450); await js(`${el('nextBtn')}.click()`); }
  }
  await cakaj(`!${el('endp')}.classList.contains('out')`, 9000, 'konec'); await spi(1800); await slika('9-konec');
  const vsota = await js(`[...document.querySelectorAll('#sum .g')].reduce((a,x)=>a+ +x.textContent,0)+' '+${el('eCap')}.textContent.match(/\\d+/)[0]+' '+document.querySelectorAll('#sum .srow').length`); const [x, y, n] = String(vsota).split(' ');
  if (x !== y || n !== '8') nap.push('vsota na koncu ' + vsota); if (await js(`document.body.innerText.includes('undefined')||document.body.innerText.includes('NaN')`)) nap.push('undefined/NaN na zaslonu');
  await js(`${el('lbBtn')}.click()`); await spi(900); await slika('9-lestvica'); if (!await js(`!!document.querySelector('#lb .me')`)) nap.push('igralca ni na lestvici');
  ws.close(); ch.kill(); await spi(300); fs.rmSync(prof, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  console.log(`${nap.length ? '✕' : '✓'} ${ime}: ${vsota}${nap.length ? '\n   ' + nap.join('\n   ') : ''}${log.length ? '\n   konzola: ' + [...new Set(log)].join(' | ').slice(0, 400) : ''}`); return nap.length;
}
const r = await Promise.all([igraj('racunalnik', 9351, false), igraj('telefon', 9352, true)]); process.exit(r.some(Boolean) ? 1 : 0);
