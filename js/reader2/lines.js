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
  const keep = use.filter(o => o === main || (lay(o.gi) && lay(o.gi) === lay(main.gi)) || (mean(o) < 5 && o.pair >= 0.5 && o.long >= 8) || o.hatch >= 5);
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
