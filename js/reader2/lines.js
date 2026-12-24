/* 新しい読み取り・段階3：線のまとまり（レイヤー＋色＋線種）ごとに役割を見分ける（画面に触らない）。
 * 線1本ずつではなく、まとまりごとに決める。今の読み取りは、まとまりごとの「使う・使わない」を元から持っているので、
 * 中身は変えずに選び方だけを変えて、区画探しをもう一度回す（回すのは legacy.js）。
 * 壁と決めるのではなく、「壁ではなさそうな物」だけを外す。決め手が無いまとまりは今まで通り使う。
 *   segs   [[x1, y1, x2, y2, まとまりの番号], …]（m）
 *   groups [{ on }]（今の読み取りが使っているか）
 *   texts  [{ t, x, y }]
 *   regions 段階1で見つけた図枠・表・表題欄 [{ type, box }] */
export const ROLE = { tiny: '細かい線（器具・曲線）', dim: '寸法の線', sheet: '表・図枠の線', other: '壁ではない線（家具・説明など）' };

export function groupStats({ segs = [], groups = [], texts = [], regions = [] } = {}) {
  const regs = regions.filter(r => r.type === 'table' || r.type === 'title').map(r => r.box), frames = regions.filter(r => r.type === 'frame').map(r => r.box);
  /* 寸法の数字（2〜7桁の数字だけの文字）を 0.5m のマスに入れて、線の真ん中の近く（35cm以内）にあるか見る */
  const grid = new Map(), key = (a, b) => a + ',' + b;
  texts.forEach(t => { if (!/^[\d,]{2,7}$/.test(String(t.t || ''))) return; const k = key(Math.round(t.x / 0.5), Math.round(t.y / 0.5)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); });
  const numNear = (x, y) => { const gx = Math.round(x / 0.5), gy = Math.round(y / 0.5); for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const a = grid.get(key(gx + dx, gy + dy)); if (a && a.some(t => Math.abs(t.x - x) <= 0.35 && Math.abs(t.y - y) <= 0.35)) return true; } return false; };
  const near = (a, b) => Math.abs(a - b) < 0.03;
  const S = groups.map((g, gi) => ({ gi, on: !!(g && g.on), n: 0, tot: 0, short: 0, reg: 0, dim: 0 }));
  segs.forEach(s => {
    const o = S[s[4]]; if (!o) return;
    const l = Math.hypot(s[2] - s[0], s[3] - s[1]), mx = (s[0] + s[2]) / 2, my = (s[1] + s[3]) / 2;
    o.n++; o.tot += l; if (l < 0.15) o.short++;
    if (regs.some(b => mx >= b[0] - 0.05 && mx <= b[2] + 0.05 && my >= b[1] - 0.05 && my <= b[3] + 0.05)) o.reg += l;
    else if (frames.some(b => (near(s[0], b[0]) && near(s[2], b[0])) || (near(s[0], b[2]) && near(s[2], b[2])) || (near(s[1], b[1]) && near(s[3], b[1])) || (near(s[1], b[3]) && near(s[3], b[3])))) o.reg += l;
    if (l >= 0.3 && numNear(mx, my)) o.dim += l;
  });
  return S.filter(o => o.n).map(o => ({ gi: o.gi, on: o.on, n: o.n, tot: o.tot, mean: o.tot / o.n, short: o.short / o.n, sheet: o.tot ? o.reg / o.tot : 0, dim: o.tot ? o.dim / o.tot : 0 }));
}

/* 役割：今使っているまとまりのうち、壁ではなさそうな物だけ返す { まとまりの番号: 役割 } */
export function roleOf(o) {
  if (!o.on) return null;
  if (o.mean < 0.03 || (o.short >= 0.97 && o.n >= 200)) return 'tiny';
  if (o.dim >= 0.45) return 'dim';
  if (o.sheet >= 0.6) return 'sheet';
  return null;
}
/* 壁のまとまり：壁は「平行な2本線」で描く。6〜26cm 離れて並ぶ線の長さを、まとまりごとに測る（同じ間隔でたくさん並ぶ物＝棚や階段は数えない）。
 *   pair 2本線の割合、long 1m以上の2本線の長さ、hatch 斜線で塗った2本線の長さ */
export function wallStats(segs = [], groups = []) {
  const by = groups.map(() => []), out = groups.map((g, gi) => ({ gi, n: 0, tot: 0, pair: 0, long: 0, hatch: 0 }));
  segs.forEach(s => { if (by[s[4]]) by[s[4]].push(s); });
  by.forEach((S, gi) => {
    const o = out[gi], L = [[], []], D = [];
    S.forEach(s => { const l = Math.hypot(s[2] - s[0], s[3] - s[1]); o.n++; o.tot += l;
      const h = Math.abs(s[1] - s[3]) < 0.004, v = Math.abs(s[0] - s[2]) < 0.004;
      if (!h && !v) { if (l < 0.4) D.push([(s[0] + s[2]) / 2, (s[1] + s[3]) / 2]); return; }
      if (l >= 0.3) L[h ? 0 : 1].push(h ? [s[1], Math.min(s[0], s[2]), Math.max(s[0], s[2])] : [s[0], Math.min(s[1], s[3]), Math.max(s[1], s[3])]); });
    let pl = 0;
    L.forEach((A, k) => { A.sort((a, b) => a[0] - b[0]);
      const Q = D.map(d => k ? d : [d[1], d[0]]).sort((a, b) => a[0] - b[0]);      // [壁に直角の位置, 壁に沿った位置]
      const from = x => { let lo = 0, hi = Q.length; while (lo < hi) { const m = (lo + hi) >> 1; if (Q[m][0] < x) lo = m + 1; else hi = m; } return lo; };
      A.forEach((a, i) => { let near = 0, mate = null;
        const see = b => { const d = Math.abs(a[0] - b[0]), ov = Math.min(a[2], b[2]) - Math.max(a[1], b[1]); if (d > 0.02 && ov > 0.25) near++; if (d >= 0.055 && d <= 0.26 && ov >= Math.max(0.3, 0.5 * Math.min(a[2] - a[1], b[2] - b[1])) && (!mate || d < Math.abs(a[0] - mate[0]))) mate = b; };
        for (let j = i - 1; j >= 0 && a[0] - A[j][0] < 0.6; j--) see(A[j]);
        for (let j = i + 1; j < A.length && A[j][0] - a[0] < 0.6; j++) see(A[j]);
        if (!mate || near > 5) return;
        const l = a[2] - a[1]; pl += l; if (l >= 1) o.long += l;
        const x0 = Math.min(a[0], mate[0]), x1 = Math.max(a[0], mate[0]), p = Math.max(a[1], mate[1]), q = Math.min(a[2], mate[2]); let c = 0;
        for (let j = from(x0); j < Q.length && Q[j][0] <= x1; j++) if (Q[j][1] >= p && Q[j][1] <= q) c++;
        if (c >= 4 && c >= (q - p) * 4) o.hatch += l; }); });
    o.pair = o.tot ? pl / o.tot : 0;
  });
  return out;
}

/* 壁のまとまりがはっきりしていて、しかも家具などの細かい線のまとまりが混ざっている図面だけ、壁のまとまりだけを残す。
 * レイヤーの名前は見ない（「壁」と書いたレイヤーに机と椅子が入っている図面があった）。はっきりしない図面では何もしない（null）。
 *   残す物：2本線が一番長いまとまり（主）・主と同じレイヤー・ほとんどが2本線のまとまり・斜線で塗った壁があるまとまり */
export function wallOnly(segs, groups, off = {}) {
  const W = wallStats(segs, groups), use = W.filter(o => groups[o.gi] && groups[o.gi].on && !off[o.gi] && o.n), mean = o => o.tot / o.n;
  if (use.reduce((t, o) => t + o.n, 0) < 3000) return null;
  const main = use.filter(o => mean(o) < 5).sort((a, b) => b.long - a.long)[0];
  if (!main || main.long < 50 || main.pair < 0.35) return null;
  if (!use.some(o => o !== main && o.n >= 1000 && mean(o) < 0.12)) return null;
  const lay = i => String(groups[i].layer || '').replace(/\s*\(点線\)$/, '');
  const keep = use.filter(o => o === main || (lay(o.gi) && lay(o.gi) === lay(main.gi)) || (mean(o) < 5 && o.pair >= 0.5 && o.long >= 8) || (mean(o) >= 0.2 && mean(o) < 5 && o.pair >= 0.4 && o.long >= 5 && o.tot < 40) || o.hatch >= 5);
  /* 残したまとまりと同じレイヤーの、色だけ違う少しの線（変更する扉の枠などを赤で描いてある）も残す。短い線が中心で、残した方（2本線が4割以上の、壁や建具らしい物）の 1/10 より少ない物だけ */
  const big = {}; keep.forEach(o => { if (o.pair < 0.4) return; big[lay(o.gi)] = Math.max(big[lay(o.gi)] || 0, o.tot); });
  use.forEach(o => { if (!keep.includes(o) && lay(o.gi) && big[lay(o.gi)] && o.tot < big[lay(o.gi)] / 10 && mean(o) < 1) keep.push(o); });
  return new Set(keep.map(o => o.gi));
}

export function groupRoles(input) {
  const st = groupStats(input), off = {};
  st.forEach(o => { const r = roleOf(o); if (r) off[o.gi] = r; });
  const keep = wallOnly(input.segs, input.groups, off);
  if (keep) st.forEach(o => { if (o.on && !off[o.gi] && !keep.has(o.gi)) off[o.gi] = 'other'; });
  /* 全部外れる時は何もしない（壁が残らないと区画が作れない） */
  if (!st.some(o => o.on && !off[o.gi])) return { off: {}, stats: st };
  /* 壁のまとまりだけを残した時は、そのレイヤーの名前も返す（器具の見分け直しに使う） */
  const layers = keep ? [...new Set([...keep].map(i => String(input.groups[i].layer || '').replace(/\s*\(点線\)$/, '')))] : null;
  return { off, stats: st, ...(layers ? { layers } : {}) };
}

/* 吹抜・エレベーターの×印：斜めの線2本で、4つの端が縦横のそろった四角の角になっている物。壁ではないので区画探しから外す。戻りは線の番号
 * segs：[[x1, y1, x2, y2], …]（m） */
export function crossMarks(segs) {
  const out = new Set(), m = new Map(), D = [];
  segs.forEach((s, i) => { const w = Math.abs(s[2] - s[0]), h = Math.abs(s[3] - s[1]); if (w < 0.5 || h < 0.5) return; D.push({ i, x0: Math.min(s[0], s[2]), x1: Math.max(s[0], s[2]), y0: Math.min(s[1], s[3]), y1: Math.max(s[1], s[3]), up: (s[2] - s[0]) * (s[3] - s[1]) > 0 }); });
  D.forEach(d => { const k = Math.round(d.x0) + ',' + Math.round(d.y0); if (!m.has(k)) m.set(k, []); m.get(k).push(d); });
  D.forEach(a => { if (!a.up) return; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) (m.get((Math.round(a.x0) + i) + ',' + (Math.round(a.y0) + j)) || []).forEach(b => {
    const tol = Math.max(0.06, Math.min(0.3, 0.05 * Math.min(a.x1 - a.x0, a.y1 - a.y0)));
    if (!b.up && ['x0', 'x1', 'y0', 'y1'].every(k => Math.abs(a[k] - b[k]) <= tol)) { out.add(a.i); out.add(b.i); } }); });
  return [...out];
}

/* 天井の照明の記号と配線：床の区切りではないので区画探しから外す。レイヤーの名前は見ない。戻りは線の番号
 *   照明：縦横の細長い四角（幅 8〜40cm・長さ 0.5〜1.4m・3倍以上の長さ）で、真ん中に、幅の半分〜1.2倍の丸がある物
 *   記号の丸：直径 25cm までで、中に線が2本以上ある丸（コンセント・誘導灯・スイッチ）
 *   配線：照明のふちから外へ出る線。角で1本ずつつながって、別の照明・小さい丸（スイッチ。直径 25cm まで）・何も無い所で終わる時だけ（壁などの線に突き当たる物は外さない）
 * segs：[[x1, y1, x2, y2], …]（m） */
export function lampMarks(segs) {
  const T = 0.015, out = new Set(), key = (a, b) => a + ',' + b, g = new Map(), len = s => Math.hypot(s[2] - s[0], s[3] - s[1]);
  const put = (x, y, i) => { const k = key(Math.floor(x / 0.05), Math.floor(y / 0.05)); if (!g.has(k)) g.set(k, []); g.get(k).push([x, y, i]); };
  segs.forEach((s, i) => { put(s[0], s[1], i); put(s[2], s[3], i); });
  const at = (x, y, not, T1 = T) => { const r = new Set(), a = Math.floor(x / 0.05), b = Math.floor(y / 0.05); for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) (g.get(key(a + u, b + v)) || []).forEach(q => { if (q[2] !== not && Math.hypot(q[0] - x, q[1] - y) <= T1) r.add(q[2]); }); return [...r]; };
  /* 丸：短い線が8本以上、輪になってつながり、どの端も真ん中から同じ遠さ */
  const seen = new Set(), rings = [];
  segs.forEach((s, i) => {
    if (seen.has(i) || len(s) > 0.2 || len(s) < 1e-4) return;
    const st = [i], L = []; seen.add(i);
    while (st.length && L.length <= 200) { const k = st.pop(), a = segs[k]; L.push(k); [[a[0], a[1]], [a[2], a[3]]].forEach(p => at(p[0], p[1], k, 0.004).forEach(j => { if (!seen.has(j) && len(segs[j]) <= 0.2) { seen.add(j); st.push(j); } })); }
    if (L.length < 8 || L.length > 200) return;
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9; L.forEach(k => { const q = segs[k]; a = Math.min(a, q[0], q[2]); c = Math.max(c, q[0], q[2]); b = Math.min(b, q[1], q[3]); d = Math.max(d, q[1], q[3]); });
    const x = (a + c) / 2, y = (b + d) / 2, r = (c - a + d - b) / 4; if (r < 0.02 || r > 0.25 || Math.abs((c - a) - (d - b)) > 0.1 * r + 0.004) return;
    const on = L.filter(k => { const q = segs[k]; return Math.abs(Math.hypot(q[0] - x, q[1] - y) - r) < 0.08 * r + 0.003 && Math.abs(Math.hypot(q[2] - x, q[3] - y) - r) < 0.08 * r + 0.003; });
    if (on.length >= 8) rings.push({ x, y, r, L });
  });
  if (!rings.length) return [];
  /* コンセント・誘導灯・スイッチなどの丸：直径 25cm までで、中に線が2本以上ある物 */
  rings.forEach(o => { if (o.r > 0.125 || o.r < 0.04) return; const inn = new Set(), a0 = Math.floor((o.x - o.r) / 0.05), a1 = Math.floor((o.x + o.r) / 0.05), b0 = Math.floor((o.y - o.r) / 0.05), b1 = Math.floor((o.y + o.r) / 0.05), own = new Set(o.L.filter(k => { const q = segs[k]; return len(q) < o.r * 0.5; }));
    for (let a = a0; a <= a1; a++) for (let b = b0; b <= b1; b++) (g.get(key(a, b)) || []).forEach(q => { const s = segs[q[2]]; if (!own.has(q[2]) && len(s) >= o.r * 0.6 && [[s[0], s[1]], [s[2], s[3]]].every(p => Math.hypot(p[0] - o.x, p[1] - o.y) <= o.r + 0.004)) inn.add(q[2]); });
    if (inn.size >= 2) { o.L.forEach(k => out.add(k)); inn.forEach(k => out.add(k)); } });
  /* 照明：丸の両わきの長い線2本と、その端をつなぐ短い線2本 */
  const lamps = [], near = (a, b) => Math.abs(a - b) <= T;
  const box = segs.map((s, i) => ({ i, x0: Math.min(s[0], s[2]), x1: Math.max(s[0], s[2]), y0: Math.min(s[1], s[3]), y1: Math.max(s[1], s[3]) })), cell = new Map();
  box.forEach(b => { const w = b.x1 - b.x0, h = b.y1 - b.y0; if (Math.max(w, h) > 1.42 || Math.max(w, h) < 0.07 || Math.min(w, h) > 0.005) return; const k = key(Math.floor((b.x0 + b.x1) / 2), Math.floor((b.y0 + b.y1) / 2)); if (!cell.has(k)) cell.set(k, []); cell.get(k).push(b); });
  rings.forEach(o => {
    const C = []; for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) C.push(...(cell.get(key(Math.floor(o.x) + u, Math.floor(o.y) + v)) || []));
    for (const hor of [true, false]) {
      const A = hor ? ['x0', 'x1', 'y0', 'y1'] : ['y0', 'y1', 'x0', 'x1'], p = hor ? o.x : o.y, q = hor ? o.y : o.x;
      const S = C.filter(b => { const l = b[A[1]] - b[A[0]]; return l >= 0.5 && l <= 1.42 && b[A[3]] - b[A[2]] <= 0.005 && Math.abs((b[A[0]] + b[A[1]]) / 2 - p) <= 0.03 && Math.abs(b[A[2]] - q) >= 0.04 && Math.abs(b[A[2]] - q) <= 0.2; });
      for (const a of S) for (const b of S) {
        const w = b[A[2]] - a[A[2]], l = a[A[1]] - a[A[0]]; if (w < 0.08 || w > 0.4 || l < 3 * w || Math.abs((a[A[2]] + b[A[2]]) / 2 - q) > 0.03 || 2 * o.r < w / 2 || 2 * o.r > w * 1.2 || !near(a[A[0]], b[A[0]]) || !near(a[A[1]], b[A[1]])) continue;
        const end = v => C.filter(z => z[A[1]] - z[A[0]] <= 0.005 && near(z[A[0]], v) && near(z[A[2]], a[A[2]]) && near(z[A[3]], b[A[2]])); const e0 = end(a[A[0]]), e1 = end(a[A[1]]); if (!e0.length || !e1.length) continue;
        lamps.push({ x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) }); [a, b, ...e0, ...e1].forEach(z => out.add(z.i)); o.L.forEach(k => out.add(k));
      }
    }
  });
  if (!lamps.length) return [...out];
  /* 配線 */
  const E = 0.02, onLamp = (x, y) => lamps.some(m => x >= m.x0 - E && x <= m.x1 + E && y >= m.y0 - E && y <= m.y1 + E && !(x > m.x0 + E && x < m.x1 - E && y > m.y0 + E && y < m.y1 - E));
  const inLamp = (x, y) => lamps.some(m => x > m.x0 + E && x < m.x1 - E && y > m.y0 + E && y < m.y1 - E), onRing = (x, y) => rings.some(o => o.r <= 0.125 && Math.hypot(o.x - x, o.y - y) <= o.r + E);
  const crosses = (x, y, not) => box.some(b => !not.has(b.i) && !out.has(b.i) && x >= b.x0 - E && x <= b.x1 + E && y >= b.y0 - E && y <= b.y1 + E && (() => { const s = segs[b.i], l = len(s); return l > 0 && Math.abs((s[2] - s[0]) * (y - s[1]) - (s[3] - s[1]) * (x - s[0])) / l <= E; })());
  segs.forEach((s, i) => {
    if (out.has(i) || len(s) < 0.1) return;
    for (const [a, b] of [[[s[0], s[1]], [s[2], s[3]]], [[s[2], s[3]], [s[0], s[1]]]]) {
      if (!onLamp(...a) || inLamp((a[0] * 9 + b[0]) / 10, (a[1] * 9 + b[1]) / 10)) continue;
      const path = new Set([i]); let k = i, e = b, ok = false;
      for (let n = 0; n < 12; n++) {
        if (onLamp(...e) || onRing(...e)) { ok = true; break; }
        const nx = at(e[0], e[1], k).filter(j => !path.has(j)); if (!nx.length) { ok = !crosses(e[0], e[1], path); break; } if (nx.length > 1) break;
        k = nx[0]; path.add(k); const t = segs[k]; e = Math.hypot(t[0] - e[0], t[1] - e[1]) <= T ? [t[2], t[3]] : [t[0], t[1]];
      }
      if (ok) { path.forEach(j => out.add(j)); return; }
    }
  });
  return [...out];
}

/* 出入口をふさぐ見えない線を引いてよいか。縦・横（8度以内。端が少しずれた入口もふさぐ）、またはどちらかの端に付いた長い壁（30cm 以上）と平行・直角（3度以内）の時だけ。
 * p・q：線の端 { inc:[{ L, dx, dy }] }、ux・uy：つなぐ向き */
export function gapOk(p, q, ux, uy) {
  if (Math.min(Math.abs(ux), Math.abs(uy)) < 0.14) return true;
  return [p, q].some(e => (e.inc || []).some(o => { if (o.L < 0.3) return false; const c = Math.abs(o.dx * ux + o.dy * uy); return c > 0.9986 || c < 0.053; }));
}
