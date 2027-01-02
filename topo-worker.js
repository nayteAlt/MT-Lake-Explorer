/* Draws the topo lines (members only) away from the page, so that moving the map never waits for them (2.74). The page sends which part of
   the map it wants (see topoNeed in index.html) and gets a picture back; when more squares have arrived, the same part comes again, fuller.
   Runs as a worker; on browsers that can't draw in one, the page loads this file as a script and calls topoDraw itself.
   The squares (fetch_topo.py): zoomed out, topo/c<w>_<s>.bin (1/2 degree, a line every 200 ft); closer in, topo/<w>_<s>.bin (1/8 degree, every
   40 ft). Each line is its height / 40, its number of points, then steps in 2e-5 degrees from the square's southwest corner, as numbers of 7 bits
   a byte. */
(() => {
const WORKER = typeof document === 'undefined';
const files = new Map(); let step = 0, TOPO = null, indexP = null, FINE = 5600, ROOT = '', last = null, again = 0, reply = () => {};
const fail = () => reply({fail: true});
function topoRead(buf) {   // [{lev, a: [x, y, ...]}, ...] plus the box around each line
  const b = new Uint8Array(buf), out = []; let i = 0;
  const num = () => { let v = 0, m = 1, c; do { c = b[i++]; v += (c & 127) * m; m *= 128; } while (c > 127); return v; };
  while (i < b.length) {
    const lev = num(), n = num(), a = new Float32Array(n * 2); let x = 0, y = 0, w = 1e9, e = -1e9, s = 1e9, t = -1e9;
    for (let k = 0; k < n; k++) {
      let d = num(); x += d & 1 ? -(d + 1) / 2 : d / 2; d = num(); y += d & 1 ? -(d + 1) / 2 : d / 2;
      a[2 * k] = x; a[2 * k + 1] = y; if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > t) t = y;
    }
    out.push({lev, a, w, e, s, n: t});
  }
  return out;
}
function file(key) {
  let f = files.get(key);
  if (f && !(f.bad && Date.now() - f.bad > 8000)) { files.delete(key); files.set(key, f); return f; }   // most recently used last
  f = {}; files.set(key, f);
  fetch(`${ROOT}topo/${key}.bin?v=${TOPO.v}`).then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); })
    .then(b => { f.d = topoRead(b); more(); }).catch(() => { f.bad = Date.now(); fail(); });
  return f;
}
const more = () => { clearTimeout(again); again = setTimeout(() => { again = 0; if (last) paint(last); }, 40); };   // squares often arrive together
function topoSquares(p, W, H, fine) {   // the squares in view: [[file, west, south], ...]
  const u = fine ? 8 : 2, have = fine ? TOPO.f : TOPO.c, out = [];
  for (let w = Math.floor(p.lon(0) * u); w <= Math.floor(p.lon(W) * u); w++) for (let s = Math.floor(p.lat(H) * u); s <= Math.floor(p.lat(0) * u); s++) {
    const k = `${w}_${s}`; if (have.has(k)) out.push([file(fine ? k : 'c' + k), w / u, s / u]);
  }
  return out;
}
/* How many feet between lines (2.76): as few lines as keep them about 8 px apart or more on average in this picture, so steep mountains start with a line
   every 1,000 or 400 ft and get the rest further in, while flat land shows every line early. */
function topoStep(list, p, W, H, fine) {
  let len = 0;
  for (const [f, lo, la] of list) if (f.d) {
    const x0 = p.x(lo), y0 = p.y(la), kx = (p.x(lo + 1) - x0) * 2e-5, ky = (p.y(la + 1) - y0) * 2e-5;
    for (const l of f.d) {
      if (l.lev % 5 || x0 + l.e * kx < 0 || x0 + l.w * kx > W || y0 + l.s * ky < 0 || y0 + l.n * ky > H) continue;
      const a = l.a; let px = x0 + a[0] * kx, py = y0 + a[1] * ky;
      for (let i = 2; i < a.length; i += 2) {
        const x = x0 + a[i] * kx, y = y0 + a[i + 1] * ky;
        if (x > 0 && y > 0 && x < W && y < H) len += Math.hypot(x - px, y - py); px = x; py = y;
      }
    }
  }
  const room = W * H / Math.max(len, 1), pick = r => fine && r >= 38 ? 1 : r >= 13 ? 5 : r >= 3.8 ? 10 : 25;   // in steps of 40 ft
  if (pick(room * 1.15) !== step && pick(room / 1.15) !== step) step = pick(room);   // right at a limit: no switching back and forth
  if (!fine && step === 1) step = 5;
  return [step, room];
}
function paintTopo(g, p, W, H) {
  let fine = p.sc >= FINE; const thin = new Path2D(), thick = new Path2D(), names = [];
  let list = topoSquares(p, W, H, fine);
  if (fine && list.some(([f]) => !f.d)) {   // until the close-up lines are here, the simple ones stand in where there are none yet
    const ready = list.filter(([f]) => f.d); if (!ready.length) { list = topoSquares(p, W, H, false); fine = false; }
  }
  const [every, room] = topoStep(list, p, W, H, fine);
  const big = every === 1 ? 5 : every === 5 ? 25 : every;   // thick lines: every 200 ft close in, then 1,000 ft; further out all lines are alike (2.77)
  const gap = 3;   // px between two points: fewer, with curves through them, look smoother than every little corner (2.77)
  for (const [f, lo, la] of list) if (f.d) {
    const x0 = p.x(lo), y0 = p.y(la), kx = (p.x(lo + 1) - x0) * 2e-5, ky = (p.y(la + 1) - y0) * 2e-5;
    for (const l of f.d) {
      const main = l.lev % big === 0; if (l.lev % every) continue;
      if (x0 + l.e * kx < 0 || x0 + l.w * kx > W || y0 + l.s * ky < 0 || y0 + l.n * ky > H) continue;
      const a = l.a, path = main ? thick : thin; let px = x0 + a[0] * kx, py = y0 + a[1] * ky, long = 0;
      const loop = a.length > 6 && a[0] === a[a.length - 2] && a[1] === a[a.length - 1], q = [px, py];
      if (loop && every > 1 && (l.e - l.w) * kx + (l.n - l.s) * -ky < 16) continue;   // specks
      for (let i = 2; i < a.length; i += 2) {
        const x = x0 + a[i] * kx, y = y0 + a[i + 1] * ky, d = Math.abs(x - px) + Math.abs(y - py);
        if (i < a.length - 2 && d < gap) continue;
        q.push(x, y); px = x; py = y; long += d;
      }
      const n = q.length; if (loop && n > 6) {   // round and round: no corner where it starts
        q.length = n - 2; const at = i => q[i % (n - 2)];
        path.moveTo((q[0] + q[2]) / 2, (q[1] + q[3]) / 2);
        for (let i = 2; i < n; i += 2) path.quadraticCurveTo(at(i), at(i + 1), (at(i) + at(i + 2)) / 2, (at(i + 1) + at(i + 3)) / 2);
        path.closePath();
      } else {
        path.moveTo(q[0], q[1]);
        for (let i = 2; i < n - 2; i += 2) path.quadraticCurveTo(q[i], q[i + 1], (q[i] + q[i + 2]) / 2, (q[i + 1] + q[i + 3]) / 2);
        path.lineTo(q[n - 2], q[n - 1]);
      }
      if (long > 170 && (main || (every > 1 && room * every / 5 > 24))) names.push([l, x0, y0, kx, ky, main ? long + 1e6 : long]);   // (flat land has few thick lines)
    }
  }
  const z = Math.max(0, Math.min(1, Math.log2(p.sc / FINE) / 3));
  g.lineJoin = 'round'; g.lineCap = 'butt';
  g.lineWidth = .9 + .2 * z; g.strokeStyle = `rgba(255,214,168,${.6 + .1 * z})`; g.stroke(thin);
  g.lineWidth = 2.2 + .8 * z; g.strokeStyle = 'rgba(50,26,8,.35)'; g.stroke(thick);
  if (every === 10) g.lineWidth = .9; else g.lineWidth = 1 + .5 * z;
  g.strokeStyle = `rgba(255,205,150,${every === 10 ? .75 : every > 1 && !fine ? .8 : .9})`; g.stroke(thick);
  // heights, written along the thick lines where they run fairly straight; the longest lines first, and never close together
  const fs = p.small ? 10 : 11, used = []; names.sort((a, b) => b[5] - a[5]);
  g.font = `600 ${fs}px "Barlow Semi Condensed",Barlow,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 3;
  g.strokeStyle = 'rgba(50,26,8,.8)'; g.fillStyle = '#ffe3c2';
  for (const [l, x0, y0, kx, ky] of names) {
    const a = l.a, n = a.length / 2, text = (l.lev * 40).toLocaleString('en-US'), half = text.length * 3 + 2; let since = 90;
    for (let i = 0, j = 0; i < n; i++) {
      const x1 = x0 + a[2 * i] * kx, y1 = y0 + a[2 * i + 1] * ky; let go = 0; j = i;
      while (j + 1 < n && Math.hypot(x0 + a[2 * j] * kx - x1, y0 + a[2 * j + 1] * ky - y1) < half * 2) {
        go += Math.hypot((a[2 * j + 2] - a[2 * j]) * kx, (a[2 * j + 3] - a[2 * j + 1]) * ky); j++; if (go > half * 3.2) break; }
      const x2 = x0 + a[2 * j] * kx, y2 = y0 + a[2 * j + 1] * ky, d = Math.hypot(x2 - x1, y2 - y1);
      if (i) since += Math.hypot((a[2 * i] - a[2 * i - 2]) * kx, (a[2 * i + 1] - a[2 * i - 1]) * ky);
      if (since < 90 || d < half * 2 || d < go * .96) continue;
      const q = half / d, x = x1 + (x2 - x1) * q, y = y1 + (y2 - y1) * q;
      if (x < 0 || y < 0 || x > W || y > H || used.some(([u, v]) => Math.abs(u - x) < 90 && Math.abs(v - y) < 90)) continue;
      used.push([x, y]); since = -260;
      let r = Math.atan2(y2 - y1, x2 - x1); if (r > Math.PI / 2) r -= Math.PI; else if (r < -Math.PI / 2) r += Math.PI;
      g.save(); g.translate(x, y); g.rotate(r); g.strokeText(text, 0, 0); g.fillText(text, 0, 0); g.restore();
    }
  }
}
function paint(m) {
  // squares still on their way: give them a moment, so a full picture isn't swapped for one with holes
  const kx0 = m.W / (m.e - m.w), ky0 = m.H / (m.n - m.s), left = (m.by ||= Date.now() + 400) - Date.now();
  const need = topoSquares({lon: x => m.w + x / kx0, lat: y => m.n - y / ky0}, m.W, m.H, m.sc >= FINE);
  if (left > 0 && need.some(([f]) => !f.d && !f.bad)) { again ||= setTimeout(() => { again = 0; if (last) paint(last); }, left + 5); return; }
  const w = Math.round(m.W * m.dpr), h = Math.round(m.H * m.dpr);
  const c = WORKER ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), {width: w, height: h});
  const g = c.getContext('2d', {willReadFrequently: true}), kx = m.W / (m.e - m.w), ky = m.H / (m.n - m.s); g.scale(m.dpr, m.dpr);
  if (m.cut) { const b = new Path2D(); m.cut.forEach(([x, y], i) => b[i ? 'lineTo' : 'moveTo'](x, y)); g.clip(b); }   // only inside Montana
  paintTopo(g, {x: v => (v - m.w) * kx, y: v => (m.n - v) * ky, lon: x => m.w + x / kx, lat: y => m.n - y / ky, sc: m.sc, small: m.small}, m.W, m.H);
  while (files.size > 90) files.delete(files.keys().next().value);   // keep memory bounded
  const pic = WORKER ? c.transferToImageBitmap() : c;
  reply({pic, w: m.w, e: m.e, s: m.s, n: m.n, sc: m.sc, id: m.id}, WORKER ? [pic] : undefined);
}
async function topoDraw(m) {
  FINE = m.fine; ROOT = m.root; last = m;
  if (!TOPO) try {
    await (indexP ||= (async () => {
      const d = await (await fetch(ROOT + 'topo/index.json')).json();
      if (WORKER) try { for (const f of [new FontFace('Barlow Semi Condensed', `url(${ROOT}fonts/BarlowSemiCondensed-600.woff2)`, {weight: '600'})]) self.fonts.add(await f.load()); } catch {}
      TOPO = {v: d.v, c: new Set(d.c), f: new Set(d.f)};
    })());
  } catch { indexP = null; fail(); return; }
  if (m === last) paint(m);
}
if (WORKER) { reply = (m, t) => postMessage(m, t); onmessage = e => topoDraw(e.data); }
else window.topoDraw = (m, cb) => { reply = cb; topoDraw(m); };
})();
