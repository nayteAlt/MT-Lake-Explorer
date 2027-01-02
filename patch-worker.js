/* Cuts the sharp pictures around lakes out of their big files (tiles3/<f>.webp, 2048 x 4096) away from the page, at the size the map needs and
   with faded edges, so that moving the map never waits for it (2.77). The page (patchPic in index.html) sends {root, v, list: [[number, file,
   slot, size], ...]} and gets back {got: [[number, size, picture], ...]} a few at a time, or {bad: [numbers]} if a file could not load.
   Runs as a worker; on browsers that can't draw in one, the page loads this file as a script and calls patchCut itself. */
(() => {
const WORKER = typeof document === 'undefined', files = new Map(), masks = {};
let jobs = [], running = false, reply = () => {}, ROOT = '', V = 0;
const sheet = n => WORKER ? new OffscreenCanvas(n, n) : Object.assign(document.createElement('canvas'), {width: n, height: n});
function load(f) {
  let p = files.get(f); if (p) { files.delete(f); files.set(f, p); return p; }   // most recently used last
  const url = `${ROOT}tiles3/${f}.webp?v=${V}`;
  p = WORKER ? fetch(url).then(r => { if (!r.ok) throw 0; return r.blob(); }).then(b => createImageBitmap(b)) : new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = url; });
  files.set(f, p); p.catch(() => files.delete(f));
  if (files.size > 4) { const [k, old] = files.entries().next().value; files.delete(k); old.then(b => b.close?.()).catch(() => {}); }   // 32 MB each
  return p;
}
function mask(n) {   // solid, fading out along the edges
  if (masks[n]) return masks[n];
  const c = masks[n] = sheet(n), g = c.getContext('2d'); g.fillRect(0, 0, n, n); g.globalCompositeOperation = 'destination-in';
  for (const [x, y] of [[n, 0], [0, n]]) {
    const gr = g.createLinearGradient(0, 0, x, y);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(.14, '#000'); gr.addColorStop(.86, '#000'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, n, n);
  }
  return c;
}
async function run() {
  if (running) return; running = true;
  while (jobs.length) {
    const f = jobs[jobs.length - 1][1], now = [], rest = [];   // the newest wish first, with others from the same file
    for (let i = jobs.length - 1; i >= 0; i--) (jobs[i][1] === f && now.length < 16 ? now : rest).push(jobs[i]);
    jobs = rest.reverse();
    try {
      const im = await load(f), big = typeof f === 'string', PS = big ? 512 : 256, cols = big ? 4 : 8, got = [];   // files b<n>: big lakes, 512 px, 4 across; the rest 256 px, 8 across
      for (const [i, , slot, n] of now) {
        const c = sheet(n), g = c.getContext('2d', {willReadFrequently: true}); g.imageSmoothingQuality = 'high';
        g.drawImage(im, (slot % cols) * PS, Math.floor(slot / cols) * PS, PS, PS, 0, 0, n, n);
        g.globalCompositeOperation = 'destination-in'; g.drawImage(mask(n), 0, 0);
        got.push([i, n, WORKER ? c.transferToImageBitmap() : c]);
      }
      reply({got}, WORKER ? got.map(x => x[2]) : undefined);
    } catch { reply({bad: now.map(x => x[0])}); }
    await new Promise(r => setTimeout(r));   // let newer wishes in
  }
  running = false;
}
/* Squares of the map's imagery (2.82): {root, squares: [[file, [[name, [x, y, w, h] or null for all of it, how big (1 = as it is)], ...]], ...]} gives {squares: [[name, picture], ...]} for
   each file, or {bad: [names]}. The newest wish first. Only in a worker. */
let wants = [], cutting = false, last = [];
async function squares() {
  if (cutting) return; cutting = true;
  while (wants.length) {
    let k = wants.length - 1; for (let i = k; i >= 0; i--) if (wants[i][0].startsWith('tiles/')) { k = i; break; }   // the wide ones first: quick, and they cover the most
    const [file, list] = wants.splice(k, 1)[0];
    try {
      let im = last.find(x => x[0] === file)?.[1];
      if (!im) { const r = await fetch(ROOT + file); if (!r.ok) throw 0; im = await createImageBitmap(await r.blob()); last.push([file, im]); if (last.length > 2) last.shift()[1].close(); }
      const got = []; for (const [id, c, part] of list) { const b = c || [0, 0, im.width, im.height]; got.push([id, await createImageBitmap(im, ...b, part < 1 ? {resizeWidth: Math.round(b[2] * part), resizeHeight: Math.round(b[3] * part), resizeQuality: 'high'} : {}), null, part]); }
      postMessage({squares: got}, got.map(x => x[1]));
    } catch { postMessage({bad: list.map(x => x[0])}); }
  }
  cutting = false; setTimeout(() => { if (!cutting && !wants.length) { for (const x of last) x[1].close(); last = []; } }, 4000);   // give the memory back
}
function patchCut(m) {
  if (m.squares) { ROOT = m.root; wants.push(...m.squares); squares(); return; }
  ROOT = m.root; V = m.v; jobs.push(...m.list); if (jobs.length > 3000) reply({bad: jobs.splice(0, jobs.length - 3000).map(x => x[0])}); run(); }
if (WORKER) { reply = (m, t) => postMessage(m, t); onmessage = e => patchCut(e.data); }
else window.patchCut = (m, cb) => { reply = cb; patchCut(m); };
})();
