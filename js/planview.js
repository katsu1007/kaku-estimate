/* 図面の表示：線・区画を SVG で描く。指で動かす・2本指で拡大・ホイールで拡大。区画をタップすると onTap(区画番号) */
const COLORS = ['#ff8a3d', '#3ccf8e', '#5ab7ff', '#f3c04f', '#c084fc', '#ff6b9a', '#8bd450', '#9aa7b8'];
export const roomColor = n => COLORS[(n || 0) % COLORS.length];
/* 新しい部屋の色の番号：まだ使っていない番号のうち、隣（外枠どうしが 30cm 以内）の部屋と同じ色にならない物。
 * polys＝新しい部屋の区画の形、others＝[{ color, polys }]。隣が8色とも使っていれば、使っていない一番小さい番号 */
export function pickColor(polys, others = []) {
  const box = P => P.flat().reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
  const a = box(polys), n = COLORS.length, e = 0.3, used = new Set(others.map(o => o.color)), near = new Set();
  others.forEach(o => { const b = box(o.polys); if (a[0] < b[2] + e && b[0] < a[2] + e && a[1] < b[3] + e && b[1] < a[3] + e) near.add((o.color || 0) % n); });
  const free = []; for (let c = 0; free.length < n; c++) if (!used.has(c)) free.push(c);
  for (let c = 0; c < used.size + n * 2; c++) if (!used.has(c) && !near.has(c % n)) return c;
  return free[0];
}

/* 器具の絵：種類ごとの色と形。背面（壁側）の向き back：N・S・E・W */
const FIX_COLOR = { toilet: '#ff8a3d', urinal: '#5ab7ff', counter: '#3ccf8e', sink: '#3ccf8e', slop: '#c084fc', trough: '#3ccf8e', bath: '#5ab7ff', kitchen: '#f3c04f', unknown: '#f3c04f' };
const FIX_LABEL = { toilet: '便器', urinal: '小便器', counter: '洗面', sink: '手洗', slop: 'SK', trough: '流し', bath: '浴槽', kitchen: 'キッチン', unknown: '？' };
function fixSymbol(x, lw) {
  const [x0, y0, x1, y1] = x.b, c = FIX_COLOR[x.t] || '#9aa7b8';
  const X0 = x0, X1 = x1, Y0 = -y1, Y1 = -y0, W = X1 - X0, H = Y1 - Y0, cx = (X0 + X1) / 2, cy = (Y0 + Y1) / 2;
  const sw = lw * 1.6, back = x.back || '';
  let g = '';
  if (x.t === 'toilet') {
    /* タンク（背面側）と便座（だ円） */
    const vert = back === 'N' || back === 'S';
    const tk = vert ? H * 0.28 : W * 0.28;
    const tank = back === 'N' ? [X0, Y0, W, tk] : back === 'S' ? [X0, Y1 - tk, W, tk] : back === 'W' ? [X0, Y0, tk, H] : back === 'E' ? [X1 - tk, Y0, tk, H] : null;
    if (tank) g += `<rect x="${tank[0]}" y="${tank[1]}" width="${tank[2]}" height="${tank[3]}" rx="${sw}" fill="${c}" fill-opacity=".35" stroke="${c}" stroke-width="${sw}"/>`;
    const ex = back === 'W' ? cx + tk / 2 : back === 'E' ? cx - tk / 2 : cx, ey = back === 'N' ? cy + tk / 2 : back === 'S' ? cy - tk / 2 : cy;
    g += `<ellipse cx="${ex}" cy="${ey}" rx="${(vert ? W : W - tk) * 0.42}" ry="${(vert ? H - tk : H) * 0.42}" fill="${c}" fill-opacity=".2" stroke="${c}" stroke-width="${sw}"/>`;
  } else if (x.t === 'counter' || x.t === 'sink' || x.t === 'slop' || x.t === 'trough' || x.t === 'kitchen') {
    g += `<rect x="${X0}" y="${Y0}" width="${W}" height="${H}" rx="${sw * 2}" fill="${c}" fill-opacity=".15" stroke="${c}" stroke-width="${sw}"/>`;
    const r = Math.min(W, H) * 0.3;
    if (x.t !== 'kitchen') g += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${c}" stroke-width="${sw}"/>`;
  } else {
    g += `<rect x="${X0}" y="${Y0}" width="${W}" height="${H}" rx="${Math.min(W, H) * 0.35}" fill="${c}" fill-opacity=".2" stroke="${c}" stroke-width="${sw}"/>`;
  }
  const fs = Math.max(0.12, Math.min(0.22, Math.min(W, H) * 0.45));
  g += `<text x="${cx}" y="${cy}" font-size="${fs}" text-anchor="middle" dominant-baseline="central" fill="${c}" font-weight="700" stroke="var(--bg)" stroke-width="${fs * 0.18}" paint-order="stroke">${FIX_LABEL[x.t] || ''}</text>`;
  return `<g>${g}</g>`;
}

/* 見つけた器具の印：図面の器具の絵はそのまま見せて、その周りに種類の色の点線の枠だけを付ける（文字は出さない） */
function fixBox(x, lw, on) {
  const [x0, y0, x1, y1] = x.b, c = FIX_COLOR[x.t] || '#9aa7b8', pad = lw * 3;
  return `<rect x="${x0 - pad}" y="${-y1 - pad}" width="${x1 - x0 + pad * 2}" height="${y1 - y0 + pad * 2}" rx="${lw * 3}" fill="${c}" fill-opacity="${on ? '.35' : '.1'}" stroke="${on ? 'var(--accent)' : c}" stroke-width="${lw * (on ? 3.5 : 1.6)}" ${on ? '' : `stroke-dasharray="${lw * 4} ${lw * 2.5}"`}><title>${FIX_LABEL[x.t] || ''}</title></rect>`;
}

/* 通り芯を出すか（端末に覚える。前のKAKUと同じ） */
const bgOn = () => { try { return localStorage.getItem('kaku-bg') !== '0'; } catch (e) { return true; } };
const gridOn = () => { try { return localStorage.getItem('kaku-grid') === '1'; } catch (e) { return false; } };
export function planView(box, plan, opt = {}) {
  const xs = [], ys = [];
  plan.segs.forEach(s => { xs.push(s[0], s[2]); ys.push(s[1], s[3]); });
  plan.faces.forEach(f => f.poly.forEach(p => { xs.push(p[0]); ys.push(p[1]); }));
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const W = Math.max(1, maxX - minX), H = Math.max(1, maxY - minY), pad = Math.max(W, H) * 0.04;
  const base = [minX - pad, -maxY - pad, W + pad * 2, H + pad * 2];   // y は上向きなので反転して描く
  let vb = base.slice();
  const lw = Math.max(W, H) / 900;
  const pathOf = S => S.map(s => `M${s[0]} ${-s[1]}L${s[2]} ${-s[3]}`).join('');
  const fs = Math.max(W, H) / 60;
  const gid = 'pvAll' + Math.random().toString(36).slice(2, 8);
  box.innerHTML = `<div class="pv-wrap"><svg class="pv" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet"><g id="${gid}">
      ${opt.bg ? `<image class="pv-bg" href="${opt.bg.src}" x="0" y="0" width="${opt.bg.w * opt.bg.s}" height="${opt.bg.h * opt.bg.s}" preserveAspectRatio="none" opacity=".35" pointer-events="none" ${bgOn() ? '' : 'display="none"'}/>` : ''}
      <g class="faces"></g>
      <path d="${pathOf(plan.dsegs || [])}" fill="none" stroke="var(--faint)" stroke-width="1" vector-effect="non-scaling-stroke" stroke-dasharray="4 3"/>
      <path d="${pathOf(plan.segs)}" fill="none" stroke="var(--text)" stroke-width="1" vector-effect="non-scaling-stroke" stroke-linecap="round" opacity=".85"/>
      ${(plan.gsegs || []).length ? `<path class="pv-grid" d="${pathOf(plan.gsegs)}" fill="none" stroke="#e5534b" stroke-width="${lw}" stroke-dasharray="${lw * 14} ${lw * 3} ${lw * 2} ${lw * 3}" opacity=".75" pointer-events="none" ${gridOn() ? '' : 'display="none"'}/>` : ''}
      ${opt.fixG ? `<path d="${opt.fixG}" transform="scale(0.001,0.001)" fill="none" stroke="var(--text)" stroke-width="1" vector-effect="non-scaling-stroke" opacity=".8" pointer-events="none"/>` : ''}
      ${opt.fixGd ? `<path d="${opt.fixGd}" transform="scale(0.001,0.001)" fill="none" stroke="var(--faint)" stroke-width="1" vector-effect="non-scaling-stroke" stroke-dasharray="4 3" pointer-events="none"/>` : ''}
      <g class="fixes" pointer-events="none"></g>
      <g class="overlay" pointer-events="none"></g>
      <g class="labels" font-size="${fs}" text-anchor="middle"></g></g></svg>
    <div class="pv-note" hidden>拡大すると、区画の番号が出ます</div>
    <div class="pv-loupe" hidden><svg xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet"><use href="#${gid}"/><g class="lp-mark"></g></svg></div>
    <div class="pv-tools">${opt.bg ? `<button class="iconbtn pv-gridbtn ${bgOn() ? 'on' : ''}" data-z="bg" aria-pressed="${bgOn()}" title="下に敷いた図を出す・隠す">図</button>` : ''}${(plan.gsegs || []).length ? `<button class="iconbtn pv-gridbtn ${gridOn() ? 'on' : ''}" data-z="grid" aria-pressed="${gridOn()}" title="通り芯を出す・隠す">芯</button>` : ''}<button class="iconbtn" data-z="in" aria-label="拡大">＋</button><button class="iconbtn" data-z="out" aria-label="縮小">－</button><button class="iconbtn" data-z="fit" aria-label="全体を表示">⤢</button></div></div>`;
  const svg = box.querySelector('svg');
  /* 区画の番号の字：区画の大きさに合わせた大きさにして、画面で小さすぎて読めない字（7px 未満）は出さない。
   * 区画が何百もある図面で、字が重なって図が見えなくなるため。拡大すると、その大きさで読める区画から順に出る */
  const fzOf = new Map();
  plan.faces.forEach(f => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; f.poly.forEach(q => { if (q[0] < a) a = q[0]; if (q[0] > c) c = q[0]; if (q[1] < b) b = q[1]; if (q[1] > d) d = q[1]; });
    fzOf.set(f.i, Math.max(0.02, Math.min(fs, (c - a) / (2.4 + 0.62 * String(f.no ?? '').length), (d - b) / 2.6))); });
  let visT = 0;
  function vis() {
    cancelAnimationFrame(visT);
    visT = requestAnimationFrame(() => {
      const r = svg.getBoundingClientRect(); if (!r.width) return;
      const sc = Math.min(r.width / vb[2], r.height / vb[3]); let hid = 0;
      svg.querySelectorAll('.labels text').forEach(t => { const fz = +t.dataset.fz || fs, on = fz * sc >= 7; if (on) { t.removeAttribute('display'); t.setAttribute('font-size', Math.min(fz, 17 / sc)); } else { t.setAttribute('display', 'none'); hid++; } });   // 大きく拡大した時は、字を画面で 17px までにする
      const note = box.querySelector('.pv-note'); if (note) note.hidden = !hid;
    });
  }
  const set = () => { svg.setAttribute('viewBox', vb.join(' ')); vis(); };
  set();
  /* 図面の縦横の比に合わせて高さを決める（横長の図面で下が空かないように） */
  const fitH = () => { const w = box.clientWidth || 600; svg.style.height = Math.round(Math.max(240, Math.min(window.innerHeight * 0.62, 560, w * base[3] / base[2]))) + 'px'; };
  fitH();
  window.addEventListener('resize', fitH);

  function paint() {
    const fsel = opt.fixSel ? opt.fixSel() : -1;
    svg.querySelector('.fixes').innerHTML = (opt.fixtures ? opt.fixtures() : []).map((x, k) => x.t === 'other' && k !== fsel ? '' : fixBox(x, lw, k === fsel)).join('');
    const sel = opt.selected ? opt.selected() : new Set();
    const owner = opt.owner ? opt.owner() : new Map();
    /* 新しい読み取りの印（図枠・表）：除外は灰色、保留は点線の枠。選んだ時・部屋にした時は、いつもの色が先 */
    const marks = (opt.marks && opt.marks()) || null, mk = f => (marks && (marks[f.i] || marks[String(f.i)])) || null;
    svg.querySelector('.faces').innerHTML = plan.faces.map(f => {
      const o = owner.get(f.i), s = sel.has(f.i), m = !s && o == null ? mk(f) : null;
      const fill = s ? 'var(--accent)' : o != null ? roomColor(o) : m && m.s === 'out' ? '#8a93a0' : 'transparent';
      const op = s ? 0.45 : o != null ? 0.22 : m && m.s === 'out' ? 0.32 : 0;
      return `<polygon data-i="${f.i}" points="${f.poly.map(p => p[0] + ',' + -p[1]).join(' ')}" fill="${fill}" fill-opacity="${op}" stroke="${s ? 'var(--accent)' : m && m.s === 'hold' ? 'var(--warn)' : 'none'}" ${m && m.s === 'hold' ? `stroke-dasharray="${lw * 6} ${lw * 4}"` : ''} stroke-width="${lw * 2.5}" style="cursor:pointer"/>`;
    }).join('');
    svg.querySelector('.labels').innerHTML = plan.faces.map(f => {
      const o = owner.get(f.i), s = sel.has(f.i);
      const m = !s && o == null ? mk(f) : null;
      const fz = fzOf.get(f.i) || fs;
      if (m) return `<text x="${f.cx}" y="${-f.cy}" font-size="${fz}" data-fz="${fz}" fill="${m.s === 'out' ? 'var(--faint)' : 'var(--warn)'}" font-weight="700" pointer-events="none">${m.s === 'out' ? (m.type === 'frame' ? '図枠' : m.type === 'title' ? '表題欄' : m.type === 'stair' ? '階段室' : m.type === 'ev' ? 'EV' : m.type === 'ps' ? 'PS' : m.type === 'nook' || m.type === 'excl' ? '対象外' : '表') : '？'}<tspan x="${f.cx}" dy="1.15em" font-weight="400" font-size="0.8em">区画${f.no}</tspan></text>`;
      return `<text x="${f.cx}" y="${-f.cy}" font-size="${fz}" data-fz="${fz}" fill="${s ? 'var(--accent)' : o != null ? roomColor(o) : 'var(--muted)'}" font-weight="700" pointer-events="none">区画${f.no}<tspan x="${f.cx}" dy="1.15em" font-weight="400" font-size="0.8em">${(Math.round(f.area * 100) / 100)}㎡</tspan></text>`;
    }).join('');
    vis();
  }
  paint();
  const overlay = html => { svg.querySelector('.overlay').innerHTML = html; };
  const scale = () => toUser(0, 0)[2];

  /* ---- 指・マウスの操作 ---- */
  const pts = new Map();
  let moved = false, startDist = 0, startVb = null, startMid = null;
  /* 画面の位置 → 図面の位置。ブラウザの変換（getScreenCTM）を使うので、拡大・移動・画面の大きさに関係なく正しい */
  const toUser = (cx, cy) => {
    const m = svg.getScreenCTM();
    if (!m) { const r = svg.getBoundingClientRect(); const s = Math.max(vb[2] / r.width, vb[3] / r.height); const ox = (r.width * s - vb[2]) / 2, oy = (r.height * s - vb[3]) / 2; return [vb[0] - ox + (cx - r.left) * s, vb[1] - oy + (cy - r.top) * s, s]; }
    const pt = svg.createSVGPoint(); pt.x = cx; pt.y = cy;
    const q = pt.matrixTransform(m.inverse());
    return [q.x, q.y, 1 / m.a];
  };
  const zoomAt = (cx, cy, k) => {
    const [ux, uy] = toUser(cx, cy);
    const nw = Math.min(base[2] * 1.5, Math.max(base[2] / 60, vb[2] / k)), f = nw / vb[2];
    vb = [ux - (ux - vb[0]) * f, uy - (uy - vb[1]) * f, vb[2] * f, vb[3] * f]; set();
  };
  /* 物をつかんで動かす（opt.onDragStart が物を返した時だけ。図はずらさない）。0.45秒押したままなら long（1個だけ動かす合図） */
  let drag = null, dragStart = null, longT = null, loupe = false, lpStart = null, lpMovedFar = false, lpAt = null;
  const lpEl = box.querySelector('.pv-loupe'), lpSvg = lpEl.querySelector('svg'), wrap = box.querySelector('.pv-wrap');
  const LP = 150, ZOOM = 3.2;
  function showLoupe(cx, cy) {
    const [ux, uy, sc] = toUser(cx, cy);
    let x = ux, y = -uy, snapped = false;
    if (opt.snap) { const q = opt.snap(x, y, sc / ZOOM); if (q && (Math.abs(q[0] - x) > 1e-9 || Math.abs(q[1] - y) > 1e-9)) snapped = true; if (q) { x = q[0]; y = q[1]; } }
    lpAt = [x, y];
    const r = LP / 2 * sc / ZOOM;
    lpSvg.setAttribute('viewBox', `${ux - r} ${uy - r} ${2 * r} ${2 * r}`);
    const k = r / 12;
    lpSvg.querySelector('.lp-mark').innerHTML = `<line x1="${ux - r}" y1="${uy}" x2="${ux + r}" y2="${uy}" stroke="var(--accent)" stroke-width="${k * 0.15}" opacity=".5"/><line x1="${ux}" y1="${uy - r}" x2="${ux}" y2="${uy + r}" stroke="var(--accent)" stroke-width="${k * 0.15}" opacity=".5"/>
      <circle cx="${x}" cy="${-y}" r="${k * (snapped ? 0.9 : 0.5)}" fill="${snapped ? 'var(--ok)' : 'var(--accent)'}" stroke="#fff" stroke-width="${k * 0.15}"/>`;
    const b = wrap.getBoundingClientRect();
    let lx = cx - b.left - LP / 2, ly = cy - b.top - LP - 40;
    if (ly < 4) ly = cy - b.top + 40;
    lx = Math.max(4, Math.min(b.width - LP - 4, lx));
    lpEl.style.left = lx + 'px'; lpEl.style.top = ly + 'px'; lpEl.hidden = false;
  }
  const hideLoupe = () => { loupe = false; lpEl.hidden = true; };
  svg.addEventListener('pointerdown', e => { svg.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = false;
    drag = null; clearTimeout(longT);
    if (pts.size === 1 && opt.onDragStart) {
      const [ux, uy, sc] = toUser(e.clientX, e.clientY);
      drag = opt.onDragStart(ux, -uy, sc) || null;
      if (drag) { dragStart = [e.clientX, e.clientY]; longT = setTimeout(() => { if (drag && !moved) { drag.long = true; if (navigator.vibrate) navigator.vibrate(15); drag.onLong && drag.onLong(); } }, 450); }
    }
    /* 虫めがね：何もつかんでいない所を0.45秒押したままにすると、指の所を大きく見せる。線の端・線の上に吸い付き、離した所に決める */
    if (pts.size === 1 && !drag) { lpStart = [e.clientX, e.clientY]; longT = setTimeout(() => { if (pts.size === 1 && !lpMovedFar) { loupe = true; if (navigator.vibrate) navigator.vibrate(15); showLoupe(e.clientX, e.clientY); } }, 450); lpMovedFar = false; }
    if (pts.size === 2) { drag = null; clearTimeout(longT); hideLoupe(); const [a, b] = [...pts.values()]; startDist = Math.hypot(a[0] - b[0], a[1] - b[1]); startVb = vb.slice(); startMid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; } });
  svg.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    const prev = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 1 && loupe) { showLoupe(e.clientX, e.clientY); return; }
    if (pts.size === 1 && lpStart && Math.hypot(e.clientX - lpStart[0], e.clientY - lpStart[1]) > 8) { lpMovedFar = true; clearTimeout(longT); }
    if (pts.size === 1 && drag) {
      const tx = e.clientX - dragStart[0], ty = e.clientY - dragStart[1];
      if (!moved && Math.hypot(tx, ty) < 6) return;
      moved = true; clearTimeout(longT);
      const s = toUser(0, 0)[2]; drag.move(tx * s, -ty * s, tx, ty);
      return;
    }
    if (pts.size === 1) {
      const dx = e.clientX - prev[0], dy = e.clientY - prev[1];
      if (Math.abs(dx) + Math.abs(dy) > 0) { if (Math.hypot(dx, dy) > 1) moved = true; const s = toUser(0, 0)[2]; vb[0] -= dx * s; vb[1] -= dy * s; set(); }
    } else if (pts.size === 2) {
      moved = true;
      const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      vb = startVb.slice(); set(); zoomAt(startMid[0], startMid[1], d / startDist);
    }
  });
  const up = e => {
    const was = pts.size; pts.delete(e.pointerId); clearTimeout(longT);
    if (loupe) {
      const at = lpAt; hideLoupe(); if (e.type !== 'pointerup' || !at) return;
      const mode = opt.mode ? opt.mode() : 'room';
      if (mode === 'room' && opt.onTap) { const f = plan.faces.find(z => { let c = false; const P = z.poly; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { if (((P[i][1] > at[1]) !== (P[j][1] > at[1])) && at[0] < (P[j][0] - P[i][0]) * (at[1] - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; } return c; }); if (f) opt.onTap(f.i); }
      else if (opt.onPoint) opt.onPoint(at[0], at[1], toUser(0, 0)[2], true);
      return;
    }
    if (drag && moved) { const d = drag; drag = null; d.end(e.type !== 'pointerup'); return; }
    drag = null;
    if (was === 1 && !moved && e.type === 'pointerup') {
      const t = document.elementFromPoint(e.clientX, e.clientY);
      const pg = t && t.closest && t.closest('polygon[data-i]');
      const [ux, uy, sc] = toUser(e.clientX, e.clientY);
      const mode = opt.mode ? opt.mode() : 'room';
      if (mode === 'room' && pg && opt.onTap) opt.onTap(+pg.dataset.i);
      else if (opt.onPoint) opt.onPoint(ux, -uy, sc);
    }
  };
  svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
  svg.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.2 : 1 / 1.2); }, { passive: false });
  box.querySelector('.pv-tools').addEventListener('click', e => {
    const z = e.target.closest('[data-z]'); if (!z) return;
    const r = svg.getBoundingClientRect();
    if (z.dataset.z === 'grid') { const on = !gridOn(); try { localStorage.setItem('kaku-grid', on ? '1' : '0'); } catch (e2) { /* 覚えられなくても表示は切り替える */ }
      const g = svg.querySelector('.pv-grid'); if (g) { if (on) g.removeAttribute('display'); else g.setAttribute('display', 'none'); }
      z.classList.toggle('on', on); z.setAttribute('aria-pressed', on); return; }
    if (z.dataset.z === 'bg') { const on = !bgOn(); try { localStorage.setItem('kaku-bg', on ? '1' : '0'); } catch (e2) { /* 表示だけ切り替える */ }
      const g = svg.querySelector('.pv-bg'); if (g) { if (on) g.removeAttribute('display'); else g.setAttribute('display', 'none'); }
      z.classList.toggle('on', on); z.setAttribute('aria-pressed', on); return; }
    if (z.dataset.z === 'fit') { vb = base.slice(); set(); } else zoomAt(r.left + r.width / 2, r.top + r.height / 2, z.dataset.z === 'in' ? 1.4 : 1 / 1.4);
  });
  return { paint, overlay, scale, lw };
}
