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

/* 壁のまとまりだけを残した図面で、外した線の中から間仕切り壁だけを拾い戻す（改修で新しく作る間仕切りは、元の壁と別のレイヤー・色で描いてあることが多い）。
 * 間仕切り：3〜13cm 離れて並ぶ、長さがそろった縦・横の2本線（60cm 以上）で、両端とも、残した線（壁・建具）か、別の間仕切りの端に付いている物。
 * つながった間仕切りの一番長い所が 1m 以上で、残した線に2か所以上で付いている時だけ（机・棚の2本線は壁から壁へ渡らないので当たらない）。戻りは線の番号
 *   segs [[x1, y1, x2, y2, まとまりの番号], …]（m）、kept 残した線か(線)、from 拾い戻してよい線か(線) */
export const furniture = o => o.n >= 700 && o.mean < 0.12;      // 家具だらけのまとまり（細かい線がたくさん）。置き型のパーテーション（FZR：1735H など）が入っているので、間仕切りを拾わない
export function partitionLines(segs, kept, from) {
  const near = 0.06, L = [[], []], cell = new Map(), key = (a, b) => a + ',' + b;
  segs.forEach((s, i) => {
    const w = Math.abs(s[2] - s[0]), h = Math.abs(s[3] - s[1]);
    if (kept(s)) { const a0 = Math.floor(Math.min(s[0], s[2]) - near), a1 = Math.floor(Math.max(s[0], s[2]) + near), b0 = Math.floor(Math.min(s[1], s[3]) - near), b1 = Math.floor(Math.max(s[1], s[3]) + near);
      if ((a1 - a0 + 1) * (b1 - b0 + 1) <= 4000) for (let a = a0; a <= a1; a++) for (let b = b0; b <= b1; b++) { const k = key(a, b); if (!cell.has(k)) cell.set(k, []); cell.get(k).push(i); } return; }
    if (!from(s) || Math.max(w, h) < 0.6 || Math.min(w, h) > 0.004) return;
    L[w > h ? 0 : 1].push(w > h ? { i, at: s[1], a: Math.min(s[0], s[2]), b: Math.max(s[0], s[2]) } : { i, at: s[0], a: Math.min(s[1], s[3]), b: Math.max(s[1], s[3]) });
  });
  const P = [];
  L.forEach((A, k) => { A.sort((p, q) => p.at - q.at); A.forEach((p, n) => { for (let j = n + 1; j < A.length && A[j].at - p.at <= 0.13; j++) { const q = A[j], d = q.at - p.at; if (d < 0.025 || Math.abs(p.a - q.a) > d + 0.02 || Math.abs(p.b - q.b) > d + 0.02) continue;
    P.push({ hor: !k, l: [p.i, q.i], lo: p.at, hi: q.at, a: Math.min(p.a, q.a), b: Math.max(p.b, q.b) }); } }); });
  const rect = (p, v) => p.hor ? [v - near, p.lo - near, v + near, p.hi + near] : [p.lo - near, v - near, p.hi + near, v + near], full = p => p.hor ? [p.a, p.lo, p.b, p.hi] : [p.lo, p.a, p.hi, p.b];
  const cut = (s, r) => { let t0 = 0, t1 = 1; const dx = s[2] - s[0], dy = s[3] - s[1]; for (const [p, q] of [[-dx, s[0] - r[0]], [dx, r[2] - s[0]], [-dy, s[1] - r[1]], [dy, r[3] - s[1]]]) { if (Math.abs(p) < 1e-9) { if (q < 0) return false; } else { const t = q / p; if (p < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t); if (t0 > t1) return false; } } return true; };
  const onWall = r => { for (let a = Math.floor(r[0]); a <= Math.floor(r[2]); a++) for (let b = Math.floor(r[1]); b <= Math.floor(r[3]); b++) if ((cell.get(key(a, b)) || []).some(i => cut(segs[i], r))) return true; return false; };
  const hit = (r, q) => r[0] <= q[2] && r[2] >= q[0] && r[1] <= q[3] && r[3] >= q[1];
  /* 残した線に沿って（15cm 以内・長さの7割以上）並ぶ物は、窓ぎわの棚や壁に付いた物なので、間仕切りにしない */
  const along = p => { const u = p.hor ? 0 : 1, w = 1 - u, by = new Map(), r = p.hor ? [p.a, p.lo - 0.15, p.b, p.hi + 0.15] : [p.lo - 0.15, p.a, p.hi + 0.15, p.b];
    for (let a = Math.floor(r[0]); a <= Math.floor(r[2]); a++) for (let b = Math.floor(r[1]); b <= Math.floor(r[3]); b++) (cell.get(key(a, b)) || []).forEach(i => { const s = segs[i]; if (Math.abs(s[w] - s[w + 2]) > 0.004 || s[w] < p.lo - 0.15 || s[w] > p.hi + 0.15) return; const c = Math.min(p.b, Math.max(s[u], s[u + 2])) - Math.max(p.a, Math.min(s[u], s[u + 2])); if (c > 0) by.set(i, c); });
    const at = new Map(); by.forEach((c, i) => { const k = Math.round(segs[i][w] * 50); at.set(k, (at.get(k) || 0) + c); }); return [...at.values()].some(c => c >= (p.b - p.a) * 0.7); };
  /* 木目・棚板など：まわり 30cm に、平行な線（拾い戻す候補の線だけ数える。点線は入れない）が6本以上並ぶ物も間仕切りにしない（テーブルの木目を壁と拾ったことがある） */
  const N = [[], []]; segs.forEach(s => { if (kept(s) || !from(s)) return; const w = Math.abs(s[2] - s[0]), h = Math.abs(s[3] - s[1]); if (Math.max(w, h) < 0.25 || Math.min(w, h) > 0.004) return; N[w > h ? 0 : 1].push(w > h ? [s[1], Math.min(s[0], s[2]), Math.max(s[0], s[2])] : [s[0], Math.min(s[1], s[3]), Math.max(s[1], s[3])]); });
  N.forEach(q => q.sort((a, b) => a[0] - b[0]));
  const grain = p => { const Q = N[p.hor ? 0 : 1], at = new Set(); let lo = 0, hi = Q.length; while (lo < hi) { const m = (lo + hi) >> 1; if (Q[m][0] < p.lo - 0.3) lo = m + 1; else hi = m; }
    for (let i = lo; i < Q.length && Q[i][0] <= p.hi + 0.3; i++) if (Math.min(p.b, Q[i][2]) - Math.max(p.a, Q[i][1]) > 0.2) at.add(Math.round(Q[i][0] * 100)); return at.size >= 6; };
  for (let i = P.length - 1; i >= 0; i--) if (along(P[i]) || grain(P[i])) P.splice(i, 1);
  P.forEach(p => { p.end = [p.a, p.b].map(v => { const r = rect(p, v); return { wall: onWall(r), to: [] , r }; }); });
  P.forEach(p => p.end.forEach(e => { P.forEach(q => { if (q !== p && !q.l.some(i => p.l.includes(i)) && hit(e.r, full(q))) e.to.push(q); }); }));
  let live = new Set(P);
  for (let go = true; go;) { go = false; live.forEach(p => { if (!p.end.every(e => e.wall || e.to.some(q => live.has(q)))) { live.delete(p); go = true; } }); }
  const out = new Set(), seen = new Set();
  live.forEach(p => { if (seen.has(p)) return; const st = [p], C = []; seen.add(p); while (st.length) { const q = st.pop(); C.push(q); live.forEach(o => { if (!seen.has(o) && (q.end.some(e => e.to.includes(o)) || o.end.some(e => e.to.includes(q)))) { seen.add(o); st.push(o); } }); }
    if (Math.max(...C.map(q => q.b - q.a)) >= 1 && C.reduce((n, q) => n + q.end.filter(e => e.wall).length, 0) >= 2) C.forEach(q => q.l.forEach(i => out.add(i))); });
  return [...out];
}

/* 壁の端をふさぐ短い線（扉の枠・壁の小口。8〜35cm。それより短いのは扉の板の厚み）を拾い戻す：両端とも、残した線（拾い戻した間仕切りも）の端に 2.5cm 以内で付いている物だけ。
 * これが無いと、部屋の床が壁の中へつながってしまう。戻りは線の番号 */
export function capLines(segs, kept, from) {
  const T = 0.025, m = new Map(), key = (a, b) => a + ',' + b;
  segs.forEach((s, i) => { if (!kept(s, i)) return; [[s[0], s[1]], [s[2], s[3]]].forEach(([x, y]) => { const k = key(Math.floor(x / 0.1), Math.floor(y / 0.1)); if (!m.has(k)) m.set(k, []); m.get(k).push([x, y, i]); }); });
  const at = (x, y) => { const r = [], a = Math.floor(x / 0.1), b = Math.floor(y / 0.1); for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) (m.get(key(a + u, b + v)) || []).forEach(q => { if (Math.hypot(q[0] - x, q[1] - y) <= T) r.push(q[2]); }); return r; };
  const out = []; segs.forEach((s, i) => { if (kept(s, i) || !from(s)) return; const w = Math.abs(s[2] - s[0]), h = Math.abs(s[3] - s[1]), l = Math.hypot(w, h); if (l < 0.08 || l > 0.35 || Math.min(w, h) > 0.004) return;
    const a = at(s[0], s[1]), b = at(s[2], s[3]); if (a.length && b.some(j => a.some(k => k !== j))) out.push(i); });
  return out;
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

/* 階段の進む線：矢印で終わる縦・横につながった線で、同じ間隔（20〜35cm）に並ぶ踏み板を5本以上、真ん中寄りで横切る物。「階段」の字が無くても、階段と踊り場が分かる。
 * 両端が矢印の線（寸法線）は使わない。戻り：[{ path: [[x1, y1, x2, y2], …], hide: [線の番号] }]。hide は進む線と矢印（床の区切りではない）。切断線（ギザギザ）は、階段とその下の物入の境目なので外さない（外すと、残った踏み板が床の切り込みになる） */
export function stairPaths(segs) {
  const E = new Map(), K = (x, y) => Math.round(x * 50) + ',' + Math.round(y * 50), len = s => Math.hypot(s[2] - s[0], s[3] - s[1]);
  segs.forEach((s, i) => { [[s[0], s[1], 0], [s[2], s[3], 1]].forEach(([x, y, e]) => { const k = K(x, y); if (!E.has(k)) E.set(k, []); E.get(k).push([i, e, x, y]); }); });
  const at = (x, y) => { const o = [], a = Math.round(x * 50), b = Math.round(y * 50); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) (E.get((a + i) + ',' + (b + j)) || []).forEach(q => { if (Math.hypot(q[2] - x, q[3] - y) <= 0.01) o.push(q); }); return o; };
  const axis = s => Math.abs(s[3] - s[1]) <= 0.004 ? 0 : Math.abs(s[2] - s[0]) <= 0.004 ? 1 : -1, other = (s, e) => e ? [s[0], s[1]] : [s[2], s[3]];
  /* 矢印：線の端に、後ろへ開く短い斜めの線が両側に1本ずつ */
  const arrow = (i, x, y) => { const s = segs[i], v = axis(s), l = len(s), back = Math.hypot(s[0] - x, s[1] - y) < 0.011 ? [s[2] - s[0], s[3] - s[1]] : [s[0] - s[2], s[1] - s[3]], side = { 1: [], '-1': [] };
    at(x, y).forEach(([j, e]) => { if (j === i) return; const q = segs[j], m = len(q); if (m < 0.04 || m > 0.4 || axis(q) >= 0) return; const o = other(q, e), dx = o[0] - x, dy = o[1] - y, c = (dx * back[0] + dy * back[1]) / (m * l); if (c < 0.6) return; side[(v ? dx : dy) > 0 ? 1 : -1].push(j); });
    return side[1].length && side[-1].length ? [...side[1], ...side[-1]] : null; };
  const flat = [[], []]; segs.forEach(s => { const v = axis(s), l = len(s); if (v >= 0 && l >= 0.6 && l <= 4) flat[v].push(v ? [s[0], Math.min(s[1], s[3]), Math.max(s[1], s[3])] : [s[1], Math.min(s[0], s[2]), Math.max(s[0], s[2])]); });
  const treads = s => { const v = axis(s), w = 1 - v, c = s[w], a = Math.min(s[v], s[v + 2]), b = Math.max(s[v], s[v + 2]), P = [...new Set(flat[w].filter(q => q[0] >= a - 0.02 && q[0] <= b + 0.02 && c - q[1] >= 0.15 && q[2] - c >= 0.15).map(q => Math.round(q[0] * 1000) / 1000))].sort((x, y) => x - y);
    return P.some((p, i) => P.slice(i + 1).some(q => { const d = q - p; if (d < 0.2 || d > 0.35) return false; let n = 2; while (P.some(r => Math.abs(r - p - d * n) <= 0.012)) n++; return n >= 5; })); };
  const out = [], used = new Set();
  segs.forEach((s, i) => { if (axis(s) < 0 || len(s) < 0.3 || used.has(i)) return;
    [0, 1].forEach(e => { const x = s[e * 2], y = s[e * 2 + 1], A = arrow(i, x, y); if (!A || used.has(i)) return;
      const chain = [i]; let cur = i, p = other(s, e);
      for (let k = 0; k < 6; k++) { const n = at(...p).filter(([j]) => !chain.includes(j) && axis(segs[j]) >= 0 && axis(segs[j]) !== axis(segs[cur]) && len(segs[j]) >= 0.3); if (n.length !== 1) break; cur = n[0][0]; chain.push(cur); p = other(segs[cur], n[0][1]); }
      if (arrow(cur, ...p) || !chain.some(j => len(segs[j]) >= 1 && treads(segs[j]))) return;
      chain.forEach(j => used.add(j));
      out.push({ path: chain.map(j => segs[j].slice(0, 4)), hide: [...chain, ...A] }); }); });
  return out;
}

/* 注記の引き出し線：矢印で終わり、反対の端の線のそばに字がある線（「トイレブース取替」など）。部屋の区切りではないので外す（床を四角く囲んで、1つの部屋に見えることがある）。
 * 両端が矢印の線（寸法線）と、数字だけの字は使わない。つながりは同じまとまり（レイヤー・色・線種）の線だけ、3本まで。戻り：線の番号（矢印も含む） */
export function leaderLines(segs, texts) {
  const T = texts.filter(t => /[ぁ-んァ-ヶｦ-ﾟ一-龠]/.test(String(t.t))); if (!T.length) return [];
  const E = new Map(), K = (x, y) => Math.round(x * 50) + ',' + Math.round(y * 50), len = s => Math.hypot(s[2] - s[0], s[3] - s[1]);
  segs.forEach((s, i) => { [[s[0], s[1], 0], [s[2], s[3], 1]].forEach(([x, y, e]) => { const k = K(x, y); if (!E.has(k)) E.set(k, []); E.get(k).push([i, e, x, y]); }); });
  const at = (x, y, g) => { const o = [], a = Math.round(x * 50), b = Math.round(y * 50); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) (E.get((a + i) + ',' + (b + j)) || []).forEach(q => { if (segs[q[0]][4] === g && Math.hypot(q[2] - x, q[3] - y) <= 0.01) o.push(q); }); return o; };
  const other = (s, e) => e ? [s[0], s[1]] : [s[2], s[3]];
  /* 矢印：線の端から後ろへ、同じ長さの短い線が両側に1本ずつ、同じくらい開く */
  const arrow = (i, e) => { const s = segs[i], l = len(s), [x, y] = other(s, 1 - e), o = other(s, e), bx = (o[0] - x) / l, by = (o[1] - y) / l, W = [[], []];
    at(x, y, s[4]).forEach(([j, f]) => { if (j === i) return; const q = segs[j], m = len(q); if (m < 0.04 || m > 0.4 || m > l * 0.8) return; const p = other(q, f), dx = (p[0] - x) / m, dy = (p[1] - y) / m, c = dx * bx + dy * by, z = dx * by - dy * bx; if (c < 0.7 || Math.abs(z) < 0.08) return; W[z > 0 ? 1 : 0].push([j, m, Math.abs(z)]); });
    for (const a of W[0]) for (const b of W[1]) if (Math.abs(a[1] - b[1]) <= 0.03 && Math.abs(a[2] - b[2]) <= 0.12) return [a[0], b[0]]; return null; };
  const near = s => { const w = s[2] - s[0], h = s[3] - s[1], l2 = w * w + h * h; return T.some(t => [0, 0.3].some(d => { const x = t.x + d, k = Math.max(0, Math.min(1, ((x - s[0]) * w + (t.y - s[1]) * h) / l2)); return Math.hypot(s[0] + w * k - x, s[1] + h * k - t.y) <= 0.4; })); };
  const out = new Set();
  segs.forEach((s, i) => { if (out.has(i) || len(s) < 0.15) return;
    [0, 1].forEach(e => { const A = arrow(i, e); if (!A) return; const chain = [i]; let cur = i, f = e;
      for (let k = 0; k < 2; k++) { const p = other(segs[cur], f), n = at(p[0], p[1], s[4]).filter(([j]) => !chain.includes(j) && !A.includes(j) && len(segs[j]) >= 0.15); if (n.length !== 1) break; cur = n[0][0]; f = n[0][1]; chain.push(cur); }
      if (arrow(cur, 1 - f) && !(cur === i && f !== e)) return; if (!near(segs[cur])) return;
      chain.concat(A).forEach(j => out.add(j)); }); });
  return [...out];
}

/* 「工事対象外」と書いてある囲い（かつが決めた・2026-12-24：どの図面でも㎡から外す）：大きい×印（斜めの線2本。点線でもよい）の中に、その字がある所。
 * 戻り：[{ box: [x0, y0, x1, y1], cut: [[x1, y1, x2, y2], …] }]。box はすぐ外のカーテンなどの線（35cm 以内）まで広げる。cut は、壁が無い辺（部屋を切り分ける線。両端は近くの壁まで延ばす）
 *   segs [[x1, y1, x2, y2, …], …]（m。点線も入れる）、texts [{ t, x, y }]、kept 壁として使っている線か(線, 番号) */
export const EXCL_RE = /^(本?工事)?対象外(部分|範囲|エリア)?$|^(本?工事)(範囲|区域)外$/;
export const isExcl = t => { const n = String(t).normalize('NFKC').replace(/\s+/g, ''); return EXCL_RE.test(n) || /^[^※*は]{1,12}内工事対象外$/.test(n); };
export function exclZones(segs, texts, kept) {
  const T = texts.filter(t => isExcl(t.t)); if (!T.length) return [];
  const D = [], A = [[], []];
  segs.forEach((s, i) => { const x0 = Math.min(s[0], s[2]), x1 = Math.max(s[0], s[2]), y0 = Math.min(s[1], s[3]), y1 = Math.max(s[1], s[3]), w = x1 - x0, h = y1 - y0;
    if (w >= 0.8 && h >= 0.8) D.push({ b: [x0, y0, x1, y1], up: (s[2] - s[0]) * (s[3] - s[1]) > 0 });
    else if (Math.max(w, h) >= 0.1 && Math.min(w, h) <= 0.004) A[w > h ? 0 : 1].push(w > h ? { at: s[1], a: x0, b: x1, k: kept(s, i) } : { at: s[0], a: y0, b: y1, k: kept(s, i) }); });
  /* 同じ向きの線が、a〜b のどれだけを覆うか */
  const cover = (L, a, b) => { const v = L.map(q => [Math.max(a, q.a), Math.min(b, q.b)]).filter(q => q[1] > q[0]).sort((p, q) => p[0] - q[0]); let t = 0, e = a; v.forEach(([p, q]) => { if (q > e) { t += q - Math.max(p, e); e = q; } }); return t / (b - a); };
  const out = [];
  T.forEach(t => {
    if (out.some(z => t.x > z.box[0] && t.x < z.box[2] && t.y > z.box[1] && t.y < z.box[3])) return;
    const N = D.filter(d => t.x > d.b[0] - 0.3 && t.x < d.b[2] && t.y > d.b[1] - 0.3 && t.y < d.b[3]); let best = null;
    N.forEach(p => { if (p.up) N.forEach(q => { if (q.up) return; const ar = b => (b[2] - b[0]) * (b[3] - b[1]), w = Math.min(p.b[2], q.b[2]) - Math.max(p.b[0], q.b[0]), h = Math.min(p.b[3], q.b[3]) - Math.max(p.b[1], q.b[1]), u = [Math.min(p.b[0], q.b[0]), Math.min(p.b[1], q.b[1]), Math.max(p.b[2], q.b[2]), Math.max(p.b[3], q.b[3])];
      if (w <= 0 || h <= 0 || w * h < ar(u) * 0.6) return; if (!best || ar(u) < ar(best)) best = u; }); });
    if (!best) return;
    const box = best.slice(), cut = [], side = k => { const v = k % 2 ? 0 : 1; return { v, a: box[v ? 1 : 0], b: box[v ? 3 : 2], out: k < 2 ? -1 : 1 }; };   // k：0 左・1 下・2 右・3 上
    for (let k = 0; k < 4; k++) { const { v, a, b, out: o } = side(k), base = best[k]; [...new Set(A[v].filter(q => (q.at - base) * o > 0.01 && (q.at - base) * o <= 0.35).map(q => q.at))].forEach(at => { if ((at - box[k]) * o > 0 && cover(A[v].filter(q => Math.abs(q.at - at) < 0.01), a, b) >= 0.7) box[k] = at; }); }
    for (let k = 0; k < 4; k++) { const { v, a, b } = side(k), at = box[k];
      if (cover(A[v].filter(q => q.k && Math.abs(q.at - at) <= 0.35 || q.k && Math.abs(q.at - best[k]) <= 0.35), a, b) >= 0.5) continue;
      /* 端を、直角の壁の線に当たる所まで延ばす（60cm まで。もう当たっていれば延ばさない） */
      const W = A[1 - v].filter(q => q.k && q.a <= at + 0.02 && q.b >= at - 0.02).map(q => q.at), end = (p, d) => { const n = W.filter(w => (w - p) * d >= -0.05 && (w - p) * d <= 0.6).sort((x, y) => (x - y) * d)[0]; return n === undefined ? p : n; };
      const p = end(a, -1), q = end(b, 1); cut.push(v ? [at, p, at, q] : [p, at, q, at]); }
    if (cut.length) out.push({ box, cut });
  });
  return out;
}

/* 切り分けた所（exclZones の cut）は壁ではないので、区画の辺のうち cut に重なる所を「扉の無い開口」にする（壁の㎡・巾木から引く）。同じ所の今までの開口は入れ替える
 *   faces [{ i, poly }]、open { 区画の i: [{ ty, len, a, b, n }] }。open を書き換えて返す */
export function cutOpenings(faces, open, cuts) {
  const pip = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  const r3 = v => Math.round(v * 1000) / 1000;
  faces.forEach(f => { const P = f.poly || [], add = []; P.forEach((a, k) => { const b = P[(k + 1) % P.length]; cuts.forEach(s => {
    const v = Math.abs(s[0] - s[2]) < Math.abs(s[1] - s[3]) ? 1 : 0, w = 1 - v; if (Math.abs(a[w] - b[w]) > 0.01 || Math.abs(a[w] - s[w]) > 0.08) return;
    const p = Math.max(Math.min(a[v], b[v]), Math.min(s[v], s[v + 2])), q = Math.min(Math.max(a[v], b[v]), Math.max(s[v], s[v + 2])); if (q - p < 0.1) return;
    const at = (x, d) => v ? [a[w] + d, x] : [x, a[w] + d], m = (p + q) / 2, o = pip(...at(m, 0.05), P) ? -1 : 1; add.push({ ty: 'g', cut: true, len: Math.round((q - p) * 100) / 100, a: at(p, 0).map(r3), b: at(q, 0).map(r3), n: v ? [o, 0] : [0, o] }); }); });
    if (!add.length) return;
    const on = r => { const x = (r.a[0] + r.b[0]) / 2, y = (r.a[1] + r.b[1]) / 2; return add.some(c => x >= Math.min(c.a[0], c.b[0]) - 0.08 && x <= Math.max(c.a[0], c.b[0]) + 0.08 && y >= Math.min(c.a[1], c.b[1]) - 0.08 && y <= Math.max(c.a[1], c.b[1]) + 0.08); };
    open[f.i] = (open[f.i] || []).filter(r => r.ty === 'd' || !on(r)).concat(add); });
  return open;
}

/* 拾い戻した間仕切り壁（partitionLines）がある所は「扉の無い開口」ではない：平行で 20cm 以内に間仕切りの線がある分を、開口から取る（残りが 30cm 未満なら消す）。
 * 前のKAKUの調べ方は、拾い戻した線を壁と知らないので、間仕切りの所を開口と見てしまう。open を書き換えて返す */
/* 扉の板の線：扉を開いた時の板が点線・別のレイヤーで描いてあると、部品は扉の閉じる向きを取り違える（0530 の洗面所）。使っていない線からも、扉の軸から出る板の線を探す
 *   doors [{ c: 軸, m: 円弧の真ん中, r: 半径 }]（図面の座標）。戻り：板の線 */
export function doorLeaves(segs, doors) {
  const h = (x, y, p) => Math.hypot(x - p[0], y - p[1]), out = [];
  doors.forEach(d => { const v = [d.m[0] - d.c[0], d.m[1] - d.c[1]], l = Math.hypot(...v) || 1, q = Math.SQRT1_2, u = [v[0] / l, v[1] / l], E = [[u[0] * q - u[1] * q, u[0] * q + u[1] * q], [u[0] * q + u[1] * q, -u[0] * q + u[1] * q]].map(e => [d.c[0] + e[0] * d.r, d.c[1] + e[1] * d.r]);
    segs.forEach(s => { if (Math.abs(s[0] - d.c[0]) > 2 || Math.abs(s[1] - d.c[1]) > 2) return; if (E.some(e => (h(s[0], s[1], d.c) < 0.06 && h(s[2], s[3], e) < 0.08) || (h(s[2], s[3], d.c) < 0.06 && h(s[0], s[1], e) < 0.08))) out.push(s.slice(0, 4)); }); });
  return out;
}

/* lines が壁の線全部の時は outer を付ける：区画の外側だけ（内側の家具は見ない）。床の塗りが壁の線の手前で止まっている所（タイルの目地・斜線で塗った壁・厚い枠）を開口にしない。
 * 「扉の無い開口」は、外側 20cm までに何の線も無い所だけになる（引き戸・窓は線があるので開口にしない＝窓は部屋の「窓」で引く） */
export function coverOpenings(open, lines, outer = false) {
  const r3 = v => Math.round(v * 1000) / 1000;
  Object.keys(open).forEach(k => { open[k] = open[k].flatMap(r => {
    if (r.ty === 'd' || r.cut) return [r];
    const v = Math.abs(r.a[0] - r.b[0]) < Math.abs(r.a[1] - r.b[1]) ? 1 : 0, w = 1 - v, a = Math.min(r.a[v], r.b[v]), b = Math.max(r.a[v], r.b[v]), at = r.a[w];
    const L = lines.filter(s => Math.abs(s[w] - s[w + 2]) <= 0.004 && Math.abs(s[w] - at) <= 0.2 && (!outer || (s[w] - at) * r.n[w] >= -0.06)).map(s => [Math.max(a, Math.min(s[v], s[v + 2]) - 0.03), Math.min(b, Math.max(s[v], s[v + 2]) + 0.03)]).filter(q => q[1] - q[0] > 0.1).sort((p, q) => p[0] - q[0]);
    if (!L.length) return [r]; const free = []; let e = a; L.forEach(([p, q]) => { if (p > e) free.push([e, p]); e = Math.max(e, q); }); if (b > e) free.push([e, b]);
    const P = x => (v ? [at, x] : [x, at]).map(r3); return free.filter(q => q[1] - q[0] >= 0.3).map(([p, q]) => ({ ...r, len: Math.round((q - p) * 100) / 100, a: P(p), b: P(q) })); });
    if (!open[k].length) delete open[k]; });
  return open;
}

/* ガラスの自動ドア（両側の動かないガラスも含めた全部）。次が全部そろった所だけ：
 *   両端のそろった平行な2本線（3〜15cm・1.5〜8m）／中の割り付けの切れ目が左右対称／真ん中を枠の外まで横切る短い印の線
 * 窓は、割り付けか真ん中の印のどちらかしか無い（0530・②で確かめた）。枠の中に開く扉の軸（hinges [[x, y]]）がある所は、両開きの扉＋横のガラスなので入れない（②の玄関）。use(s, i)：見る線。戻り [{ v: 0横・1縦, a, b, p, q（枠の2本線の位置）, tick: [印の線の番号] }] */
export function glassDoors(segs, use = () => true, hinges = []) {
  const out = [];
  [0, 1].forEach(v => { const w = 1 - v, L = [], T = [];
    segs.forEach((s, i) => { if (!use(s, i)) return; const dv = Math.abs(s[v] - s[v + 2]), dw = Math.abs(s[w] - s[w + 2]);
      if (dw < 0.004 && dv > 0.2 && dv <= 8) L.push([Math.min(s[v], s[v + 2]), Math.max(s[v], s[v + 2]), s[w]]);
      else if (dv < 0.004 && dw > 0.1 && dw < 1.2) T.push([s[v], Math.min(s[w], s[w + 2]), Math.max(s[w], s[w + 2]), i]); });
    const B = L.filter(l => l[1] - l[0] >= 1.5).sort((x, y) => x[2] - y[2]);
    B.forEach((x, i) => { for (let j = i + 1; j < B.length && B[j][2] - x[2] <= 0.15; j++) { const y = B[j];
      if (y[2] - x[2] < 0.03 || Math.abs(x[0] - y[0]) > 0.02 || Math.abs(x[1] - y[1]) > 0.02) continue;
      const [a, b] = x, m = (a + b) / 2, tick = T.filter(t => Math.abs(t[0] - m) < 0.03 && t[1] < x[2] - 0.05 && t[2] > y[2] + 0.05).map(t => t[3]); if (!tick.length) continue;
      const cut = L.filter(l => l[2] > x[2] + 0.003 && l[2] < y[2] - 0.003 && l[0] >= a - 0.03 && l[1] <= b + 0.03).flatMap(l => [l[0], l[1]]).filter(c => c > a + 0.2 && c < b - 0.2);
      if (!cut.some(c => c < m - 0.2 && cut.some(d => Math.abs(2 * m - c - d) < 0.03))) continue;
      const o = out.find(o => o.v === v && Math.abs(o.a - a) < 0.05 && Math.abs(o.b - b) < 0.05 && x[2] - o.q <= 0.15);
      if (o) { o.q = Math.max(o.q, y[2]); tick.forEach(t => { if (!o.tick.includes(t)) o.tick.push(t); }); } else out.push({ v, a, b, p: x[2], q: y[2], tick }); } }); });
  return out.filter(o => !hinges.some(h => h[o.v] > o.a - 0.05 && h[o.v] < o.b + 0.05 && h[1 - o.v] > o.p - 0.2 && h[1 - o.v] < o.q + 0.2));
}

/* ガラスの自動ドアに面した区画の辺を、端から端まで開口にする（かつ：全部ガラスの自動ドア＝壁から引く）。辺が段になっていても1か所。重なる開口・ドアは入れ替える。open を書き換えて返す */
export function glassOpenings(faces, open, doors) {
  const r3 = x => Math.round(x * 1000) / 1000;
  faces.forEach(f => { const P = f.poly || []; let area = 0; P.forEach((a, k) => { const b = P[(k + 1) % P.length]; area += a[0] * b[1] - b[0] * a[1]; });
    doors.forEach(g => { const { v } = g, w = 1 - v, S = { 1: [], '-1': [] };
      P.forEach((a, k) => { const b = P[(k + 1) % P.length]; if (Math.abs(a[w] - b[w]) > 0.02 || Math.abs(a[v] - b[v]) < 0.05) return;
        const n = Math.sign((b[v] - a[v]) * area) * (v ? 1 : -1), d = n > 0 ? g.p - a[w] : a[w] - g.q; if (d < -(g.q - g.p) - 0.02 || d > 0.25) return; /* n：区画の外を向く向き */
        const p = Math.max(g.a, Math.min(a[v], b[v])), q = Math.min(g.b, Math.max(a[v], b[v])); if (q - p > 0.03) S[n].push([p, q, a[w]]); });
      [1, -1].forEach(n => { const E = S[n]; if (!E.length) return; const lo = Math.min(...E.map(e => e[0])), hi = Math.max(...E.map(e => e[1])), sum = E.reduce((t, e) => t + e[1] - e[0], 0); if (hi - lo < 0.3 || sum < (hi - lo) * 0.7) return;
        const at = E.reduce((x, e) => (e[1] - e[0] > x[1] - x[0] ? e : x))[2], pt = x => (v ? [at, x] : [x, at]).map(r3);
        const on = r => { const c = (r.a[v] + r.b[v]) / 2; return c > lo - 0.05 && c < hi + 0.05 && Math.abs((r.a[w] + r.b[w]) / 2 - at) < 0.3 && Math.abs(r.a[w] - r.b[w]) < 0.1; };
        open[f.i] = (open[f.i] || []).filter(r => !on(r)).concat({ ty: 'g', cut: true, glass: true, len: Math.round((hi - lo) * 100) / 100, a: pt(lo), b: pt(hi), n: v ? [n, 0] : [0, n] }); }); }); });
  return open;
}

/* 扉・窓の真ん中に付いている印の線（16cm〜1.2m。両端がどこにも付いていない・枠の2本線 1.5〜12cm を直角に横切る）。床に切り込みを作るし、
 * 印の端から見えない線が引かれて部屋が割れる（①の便所）ので外す。枠の長さが、そのまま扉の幅になる（引き戸・親子扉も）。
 * 戻り [{ i: 線の番号, v: 枠の向き 0横・1縦, a, b: 枠の端, p, q: 枠の線の位置 }]。枠が 2.1〜4.2m の物は wide: true（両開きの玄関と横のガラスなど。印は外さず、開口にしないためだけに使う） */
export function doorTicks(segs, use = () => true) {
  const E = new Map(), R = [new Map(), new Map()], K = 0.05, key = (x, y) => x + ',' + y, out = [];
  segs.forEach((s, i) => { if (!use(s, i)) return;
    [[s[0], s[1]], [s[2], s[3]]].forEach(([x, y]) => { const k = key(Math.round(x / K), Math.round(y / K)); if (!E.has(k)) E.set(k, []); E.get(k).push([x, y, i]); });
    [0, 1].forEach(v => { const w = 1 - v, lo = Math.min(s[v], s[v + 2]), hi = Math.max(s[v], s[v + 2]); if (Math.abs(s[w] - s[w + 2]) > 0.004 || hi - lo < 0.25 || hi - lo > 200) return;
      for (let q = Math.floor(lo); q <= Math.floor(hi); q++) { const k = key(q, Math.floor(s[w])); if (!R[v].has(k)) R[v].set(k, []); R[v].get(k).push([lo, hi, s[w]]); } }); });
  segs.forEach((s, i) => { if (!use(s, i)) return; [0, 1].forEach(v => { const w = 1 - v, m = s[v], lo = Math.min(s[w], s[w + 2]), hi = Math.max(s[w], s[w + 2]);
    if (Math.abs(m - s[v + 2]) > 0.004 || hi - lo < 0.16 || hi - lo > 1.2) return;
    if ([[s[0], s[1]], [s[2], s[3]]].some(([x, y]) => { const X = Math.round(x / K), Y = Math.round(y / K); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if ((E.get(key(X + a, Y + b)) || []).some(e => e[2] !== i && Math.abs(e[0] - x) < 0.02 && Math.abs(e[1] - y) < 0.02)) return true; return false; })) return;
    const C = []; let bad = false; for (let q = Math.floor(lo - 0.02); q <= Math.floor(hi + 0.02); q++) (R[v].get(key(Math.floor(m), q)) || []).forEach(l => { if (m < l[0] - 0.05 || m > l[1] + 0.05) return;
      if (Math.abs(l[2] - lo) < 0.01 || Math.abs(l[2] - hi) < 0.01) bad = true; else if (l[2] > lo + 0.04 && l[2] < hi - 0.04) C.push(l); });
    if (bad || !C.some(x => C.some(y => y[2] - x[2] >= 0.015 && y[2] - x[2] <= 0.12))) return;
    const mid = l => Math.abs((m - l[0]) / (l[1] - l[0]) - 0.5), best = Math.min(...C.map(mid)); if (best > 0.25) return;
    const F = C.filter(l => mid(l) < best + 0.03).sort((x, y) => y[1] - y[0] - (x[1] - x[0]))[0], len = F[1] - F[0]; if (len < 0.5 || len > 4.2) return;
    out.push({ i, v, a: F[0], b: F[1], p: Math.min(...C.map(l => l[2])), q: Math.max(...C.map(l => l[2])), ...(len > 2.1 ? { wide: true } : {}) }); }); });
  return out;
}

/* 印の付いた扉（引き戸・親子扉も）を、その幅のドアとして入れる。両側に区画がある所だけ（片方は扉の半分以上、もう片方は7割以上に面している）。重なる開口・短いドアは入れ替える。
 * 片側だけに区画がある所（外の窓・外の扉）は、窓と見分けが付かないので、窓と同じに扱う＝「扉の無い開口」から外すだけ */
export function tickDoors(faces, open, ticks) {
  const r3 = x => Math.round(x * 1000) / 1000;
  const A = faces.map(f => (f.poly || []).reduce((t, a, k, P) => { const b = P[(k + 1) % P.length]; return t + a[0] * b[1] - b[0] * a[1]; }, 0));
  ticks.forEach(g => { const { v } = g, w = 1 - v, L = g.b - g.a, hit = { 1: null, '-1': null };
    faces.forEach((f, fi) => { const P = f.poly || [], S = { 1: null, '-1': null }; P.forEach((a, k) => { const b = P[(k + 1) % P.length]; if (Math.abs(a[w] - b[w]) > 0.02) return;
      const n = Math.sign((b[v] - a[v]) * A[fi]) * (v ? 1 : -1), d = n > 0 ? g.p - a[w] : a[w] - g.q, lo = Math.max(g.a, Math.min(a[v], b[v])), hi = Math.min(g.b, Math.max(a[v], b[v]));
      if (d < -(g.q - g.p) - 0.12 || d > 0.42 || hi - lo < 0.04) return; const q = S[n]; if (!q) S[n] = { f, lo, hi, sum: hi - lo, top: hi - lo, at: a[w] }; else { q.lo = Math.min(q.lo, lo); q.hi = Math.max(q.hi, hi); q.sum += hi - lo; if (hi - lo > q.top) { q.top = hi - lo; q.at = a[w]; } } });
      [1, -1].forEach(n => { if (S[n] && (!hit[n] || S[n].sum > hit[n].sum)) hit[n] = S[n]; }); });
    const on = ({ lo, hi, at }, n) => r => { if (r.cut || Math.abs(r.a[w] - r.b[w]) > 0.1 || Math.abs((r.a[w] + r.b[w]) / 2 - at) > 0.4 || r.n[w] * n < 0) return false; const c = (r.a[v] + r.b[v]) / 2; return c > lo - 0.05 && c < hi + 0.05; };
    const R = [hit[1], hit[-1]].map(h => (h ? h.sum / L : 0)), both = !g.wide && Math.min(...R) >= 0.5 && Math.max(...R) >= 0.7;
    [1, -1].forEach(n => { const h = hit[n]; if (!h) return; const { f, lo, hi, at } = h, pt = x => (v ? [at, x] : [x, at]).map(r3), Q = open[f.i] || [], hits = on(h, n);
      if (!both) { if ((g.wide || !hit[-n]) && h.sum >= L * 0.7) { const k = Q.filter(r => r.ty === 'd' || !hits(r)); if (k.length) open[f.i] = k; else delete open[f.i]; } return; }
      if (Q.some(r => r.cut && Math.abs((r.a[w] + r.b[w]) / 2 - at) < 0.4 && Math.min(hi, Math.max(r.a[v], r.b[v])) - Math.max(lo, Math.min(r.a[v], r.b[v])) > 0.1)) return;     // 端から端まで開口にした所（ガラスの自動ドアなど）はそのまま
      open[f.i] = Q.filter(r => !hits(r)).concat({ ty: 'd', len: Math.round((hi - lo) * 100) / 100, a: pt(lo), b: pt(hi), n: v ? [n, 0] : [0, n], tick: true }); });
    /* 同じ扉を直角の向きにも見ている時（扉を開いた向きの壁に付いたドア）は、印のある方が正しい */
    if (both) Object.keys(open).forEach(k => { const keep = open[k].filter(r => !(r.ty === 'd' && !r.tick && Math.abs(r.a[v] - r.b[v]) < 0.05 && Math.abs(r.len - L) < 0.12 && [g.a, g.b].some(e => [r.a, r.b].some(z => Math.abs(z[v] - e) < 0.35 && z[w] > g.p - 0.2 && z[w] < g.q + 0.2)))); if (keep.length) open[k] = keep; else delete open[k]; }); });
  /* 扉の向こう側（45cm まで）が「扉の無い開口」になっている時は、同じ扉なのでドアにそろえる */
  const D = Object.values(open).flat().filter(r => r.ty === 'd');
  Object.values(open).forEach(L => L.forEach(r => { if (r.ty === 'd' || r.cut) return; const v = Math.abs(r.a[0] - r.b[0]) < Math.abs(r.a[1] - r.b[1]) ? 1 : 0, w = 1 - v, lo = Math.min(r.a[v], r.b[v]), hi = Math.max(r.a[v], r.b[v]);
    if (D.some(d => Math.abs(d.a[w] - d.b[w]) < 0.1 && d.n[w] * r.n[w] < 0 && (d.a[w] - r.a[w]) * r.n[w] > 0 && Math.abs(d.a[w] - r.a[w]) <= 0.45 && Math.min(hi, Math.max(d.a[v], d.b[v])) - Math.max(lo, Math.min(d.a[v], d.b[v])) >= (hi - lo) * 0.7)) r.ty = 'd'; }));
  Object.values(open).forEach(L => L.forEach(r => { delete r.tick; }));
  return open;
}

/* 出入口をふさぐ見えない線を引いてよいか。縦・横（8度以内。端が少しずれた入口もふさぐ）、またはどちらかの端に付いた長い壁（30cm 以上）と平行・直角（3度以内）の時だけ。
 * p・q：線の端 { inc:[{ L, dx, dy }] }、ux・uy：つなぐ向き */
export function gapOk(p, q, ux, uy) {
  if (Math.min(Math.abs(ux), Math.abs(uy)) < 0.14) return true;
  return [p, q].some(e => (e.inc || []).some(o => { if (o.L < 0.3) return false; const c = Math.abs(o.dx * ux + o.dy * uy); return c > 0.9986 || c < 0.053; }));
}
