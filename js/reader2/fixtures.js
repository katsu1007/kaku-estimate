/* 新しい読み取り：衛生器具を形で見分ける（画面に触らない）。
 * 壁・便器・小便器が全部1つのレイヤーに描いてある図面では、今の読み取りはレイヤーごと「壁」と見て、器具を1つも拾えない。
 * ここでは、壁のまとまりだけを使うと決めた図面（lines.js の wallOnly）で、そのレイヤーの小さい曲線の形だけを見る。
 *   ents   [{ k:'line'|'arc'|'circle'|'poly', ly, a, b, c, r, pts, closed }]（mm）
 *   layers 使うレイヤーの名前の一覧
 *   faces  [{ i, name, area, poly }]（m）
 *   walls  [[x1, y1, x2, y2], …]（m。壁のまとまりの線。背中がどちらの壁に付いているかを決めるのに使う）
 * 戻り：[{ t, b:[x0,y0,x1,y1], back:'N'|'E'|'S'|'W'|'', out:null, bowls? }]（bowls：1台に並んだボウルの数。2つ以上の時だけ）。便所らしい場所に無い小便器・洗面の形は 'unknown'（判定保留） */
const pip = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const WET = /便所|トイレ|化粧|洗面|手洗|WC|W\.C|SK|掃除|男子|女子|多目的|湯沸|給湯/i;

export function findFixtures({ ents = [], layers = [], faces = [], walls = [] } = {}) {
  const LY = new Set(layers), it = [], drains = [], bowls = [], longs = [];
  ents.forEach(e => {
    if (!e || !LY.has(e.ly || '') || e.dash) return;
    if (e.k === 'circle' && !e.ell) { const c = [e.c[0] / 1000, e.c[1] / 1000], r = e.r / 1000; if (r >= 0.01 && r <= 0.06) drains.push({ c, r }); else if (r >= 0.15 && r <= 0.28) bowls.push([c[0] - r, c[1] - r, c[0] + r, c[1] + r]); return; }
    let P = e.k === 'line' ? [e.a, e.b] : e.k === 'arc' || e.k === 'poly' ? e.pts : e.ell; if (!P || P.length < 2) return;
    P = P.map(p => [p[0] / 1000, p[1] / 1000]); if (e.k === 'arc' && e.r >= 450 && Math.abs(e.sweep || 0) > 45) return;   // 扉
    const b = [Math.min(...P.map(p => p[0])), Math.min(...P.map(p => p[1])), Math.max(...P.map(p => p[0])), Math.max(...P.map(p => p[1]))];
    if (e.k === 'line' && Math.max(b[2] - b[0], b[3] - b[1]) >= 0.3) longs.push(b);                             // 洗面台の台の線を探すのに使う
    if (Math.max(b[2] - b[0], b[3] - b[1]) > 0.75) return;                                                     // 壁・長い線
    const slant = e.k === 'line' && b[2] - b[0] > 0.002 && b[3] - b[1] > 0.002 && Math.hypot(b[2] - b[0], b[3] - b[1]) < 0.12;
    it.push({ b, ly: e.ly, e: [P[0], P[P.length - 1]], cv: e.k === 'arc' || !!e.ell || e.k === 'poly' && P.length > 8 ? 1 : slant ? 0.5 : 0 });
  });
  /* 端が触れている物どうしをつなぐ（4mm 以内） */
  const par = it.map((_, i) => i), f = i => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; }, cell = new Map(), T = 0.004;
  it.forEach((o, i) => o.e.forEach(p => { const gx = Math.floor(p[0] / T), gy = Math.floor(p[1] / T);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) (cell.get((gx + dx) + ',' + (gy + dy)) || []).forEach(q => { if (it[q.i].ly === o.ly && Math.hypot(q.p[0] - p[0], q.p[1] - p[1]) <= T) par[f(i)] = f(q.i); });
    const k = gx + ',' + gy; if (!cell.has(k)) cell.set(k, []); cell.get(k).push({ p, i }); }));
  const G = new Map(); it.forEach((o, i) => { const r = f(i), g = G.get(r); if (!g) G.set(r, { ly: o.ly, b: o.b.slice(), cv: o.cv, n: 1 }); else { g.b = [Math.min(g.b[0], o.b[0]), Math.min(g.b[1], o.b[1]), Math.max(g.b[2], o.b[2]), Math.max(g.b[3], o.b[3])]; g.cv += o.cv; g.n++; } });
  /* 曲線のある形だけ残し、重なっている形（便座とふた・小便器の外と中）は、合わせて 0.9m 以下なら1つにする */
  let S = [...G.values()].filter(g => g.cv >= 1 && Math.max(g.b[2] - g.b[0], g.b[3] - g.b[1]) <= 0.9), ch = true;
  while (ch) { ch = false; S.sort((a, b) => a.b[0] - b.b[0]);
    for (let i = 0; i < S.length && !ch; i++) for (let j = i + 1; j < S.length; j++) { const a = S[i], c = S[j]; if (c.b[0] > a.b[2] + 0.02) break; if (a.ly !== c.ly || c.b[1] > a.b[3] + 0.02 || a.b[1] > c.b[3] + 0.02) continue;
      const u = [Math.min(a.b[0], c.b[0]), Math.min(a.b[1], c.b[1]), Math.max(a.b[2], c.b[2]), Math.max(a.b[3], c.b[3])]; if (Math.max(u[2] - u[0], u[3] - u[1]) > 0.9) continue;
      a.b = u; a.cv += c.cv; a.n += c.n; S.splice(j, 1); ch = true; break; } }
  const F = faces.filter(q => q && q.poly && q.poly.length >= 3).slice().sort((a, b) => a.area - b.area), mid = b => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  const out = [], put = (t, b, sure) => { const c = mid(b), face = F.find(q => pip(c[0], c[1], q.poly)); out.push({ t, b: b.map(v => Math.round(v * 1000) / 1000), back: '', out: null, sure, c, face }); };
  S.forEach(g => {
    const w = g.b[2] - g.b[0], h = g.b[3] - g.b[1], s = Math.min(w, h), l = Math.max(w, h), k = l / (s || 1), hole = drains.some(d => d.c[0] > g.b[0] && d.c[0] < g.b[2] && d.c[1] > g.b[1] && d.c[1] < g.b[3]);
    if (hole && s >= 0.33 && l <= 0.9) { if (k < 1.2 && l <= 0.7) put('slop', g.b, true); else if (k < 2.2) put('sink', g.b, true); }
    else if (!hole && s >= 0.3 && s <= 0.5 && l >= 0.55 && l <= 0.85 && k >= 1.3 && g.cv >= 4) put('toilet', g.b, true);
    else if (!hole && s >= 0.28 && l <= 0.55 && k < 1.45 && g.cv >= 5) put('urinal', g.b, false);
  });
  /* 1つの台に並んだボウルは、洗面台1台にまとめる（0530 の1階で、ボウル2つの洗面化粧台1台を2台と数えていた）。
   * 台と見るのは、並んだボウルの手前と奥の両方（20cm 以内）に、全部のボウルにかかる線があり、ボウルの間に仕切りの線が無い時だけ。
   * 奥の壁1本だけでは、壁に別々に付いた洗面器かもしれないのでまとめない */
  const tableOf = (a, c) => {
    for (const [u, v] of [[0, 1], [1, 0]]) {                                                                 // u：並ぶ向き、v：奥行の向き
      if (Math.abs(mid(a)[v] - mid(c)[v]) > 0.05) continue;
      const lo = Math.min(a[u], c[u]), hi = Math.max(a[u + 2], c[u + 2]), v0 = Math.min(a[v], c[v]), v1 = Math.max(a[v + 2], c[v + 2]), g0 = Math.min(a[u + 2], c[u + 2]), g1 = Math.max(a[u], c[u]);
      if (g1 - g0 > 1.2) continue;
      const along = longs.filter(q => q[v + 2] - q[v] < 0.005 && q[u] <= lo && q[u + 2] >= hi);
      const L = along.filter(q => q[v] <= v0 && q[v] >= v0 - 0.2).sort((p, q) => q[v] - p[v])[0], R = along.filter(q => q[v] >= v1 && q[v] <= v1 + 0.2).sort((p, q) => p[v] - q[v])[0];
      if (!L || !R || longs.some(q => q[u + 2] - q[u] < 0.005 && q[u] > g0 - 0.02 && q[u] < g1 + 0.02 && Math.min(q[v + 2], v1) - Math.max(q[v], v0) > (v1 - v0) / 2)) continue;
      const t = []; t[u] = Math.max(L[u], R[u]); t[u + 2] = Math.min(L[u + 2], R[u + 2]); t[v] = L[v]; t[v + 2] = R[v]; return t;
    }
    return null;
  };
  const tables = [];
  for (let i = 0; i < bowls.length; i++) for (let j = i + 1; j < bowls.length; j++) {
    const t = tableOf(bowls[i], bowls[j]); if (!t) continue;
    const g = tables.find(q => q.m.has(i) || q.m.has(j)); if (g) { g.m.add(i); g.m.add(j); } else tables.push({ b: t, m: new Set([i, j]) });
  }
  const used = new Set(); tables.forEach(g => { g.m.forEach(i => used.add(i)); put('counter', g.b, false); out[out.length - 1].bowls = g.m.size; });
  bowls.forEach((b, i) => { if (used.has(i)) return; const c = mid(b); if (!out.some(o => c[0] > o.b[0] && c[0] < o.b[2] && c[1] > o.b[1] && c[1] < o.b[3])) put('counter', b, false); });
  /* 背中：40cm 以内で一番近い、器具の幅の半分以上にかかる壁の線。便器は長い向きの両端だけ見る */
  const H = [], V = []; walls.forEach(q => { if (Math.hypot(q[2] - q[0], q[3] - q[1]) < 0.5) return; if (Math.abs(q[1] - q[3]) < 0.005) H.push([q[1], Math.min(q[0], q[2]), Math.max(q[0], q[2])]); else if (Math.abs(q[0] - q[2]) < 0.005) V.push([q[0], Math.min(q[1], q[3]), Math.max(q[1], q[3])]); });
  const backOf = (t, b) => { const w = b[2] - b[0], h = b[3] - b[1]; let best = null;
    [['N', H, b[3], 1, b[0], b[2]], ['S', H, b[1], -1, b[0], b[2]], ['E', V, b[2], 1, b[1], b[3]], ['W', V, b[0], -1, b[1], b[3]]].forEach(([k, L, at, sg, lo, hi]) => {
      if (t === 'toilet' && (h > w) !== (L === H)) return;
      L.forEach(q => { const d = (q[0] - at) * sg; if (d < -0.02 || d > 0.4 || Math.min(hi, q[2]) - Math.max(lo, q[1]) < (hi - lo) / 2) return; if (!best || d < best.d - 0.005) best = { d, k }; }); });
    return best ? best.k : ''; };
  const wc = out.filter(o => o.t === 'toilet');
  return out.map(o => {
    const ok = o.sure || (o.face && WET.test(o.face.name || '')) || wc.some(q => Math.hypot(q.c[0] - o.c[0], q.c[1] - o.c[1]) <= 6);
    return { t: ok ? o.t : 'unknown', b: o.b, back: backOf(o.t, o.b), out: o.out, ...(o.bowls ? { bowls: o.bowls } : {}) };
  });
}

/* 器具と同じレイヤーに区画の線を引いた図面の直し（今までの読み取りの器具にも使う）。
 * 線で囲んだ便所のブースは、囲みの線と中の便器がひとまとまりになって、「浴槽」と数えられたり、何も数えられずに消えたりする。
 * 囲みの線を外してもう一度見分け、線に囲まれていた・触れていた器具だけ、1つずつ差し替える（本物の浴槽や、ほかの器具はそのまま残す）。
 * build：前のKAKUの器具の見分け（KF_build）。ents は mm、faces は m */
export function rebuildBooths(ents, faces, first, build) {
  if (!first || !first.fx) return first;
  const M = p => [p[0] / 1000, p[1] / 1000], E = [], S = [];
  /* 縦・横のまっすぐな線だけを見る（手で引いた線の少しの傾きは許す）。v：縦、at：場所、lo〜hi：端から端 */
  const seg = (a, b) => { const dx = Math.abs(a[0] - b[0]), dy = Math.abs(a[1] - b[1]), v = dx < Math.max(0.01, dy * 0.06), h = dy < Math.max(0.01, dx * 0.06); if (v === h) return null; const k = v ? 1 : 0; return { v, at: (a[1 - k] + b[1 - k]) / 2, lo: Math.min(a[k], b[k]), hi: Math.max(a[k], b[k]), ends: [a, b] }; };
  const ring = P => P.forEach((q, i) => { const e = seg(q, P[(i + 1) % P.length]); if (e) E.push(e); });
  first.fx.forEach(x => { if (x.t === 'bath') ring([[x.b[0], x.b[1]], [x.b[2], x.b[1]], [x.b[2], x.b[3]], [x.b[0], x.b[3]]]); }); (faces || []).forEach(f => ring(f.poly));
  ents.forEach((e, i) => {
    if (e.k === 'line') { const q = seg(M(e.a), M(e.b)); if (q && q.hi - q.lo >= 0.6) S.push({ ...q, i, ly: e.ly || '' }); return; }
    if (e.k !== 'poly' || e.bul || !e.pts || e.pts.length > 12) return;
    const P = e.pts.map(M), n = P.length, shut = e.closed || n > 3 && Math.hypot(P[0][0] - P[n - 1][0], P[0][1] - P[n - 1][1]) < 0.01;
    for (let j = 0; j < (e.closed ? n : n - 1); j++) { const q = seg(P[j], P[(j + 1) % n]); if (q && q.hi - q.lo >= 0.6) S.push({ ...q, i, j, ly: e.ly || '', shut }); }
  });
  /* 囲みの線：浴槽と見た四角か区画の辺に長さの8割以上が重なる線、閉じた形の辺、両端がほかの長い線の端と直角に合う線 */
  const along = q => E.some(e => e.v === q.v && Math.abs(e.at - q.at) <= 0.03 && Math.min(q.hi, e.hi + 0.03) - Math.max(q.lo, e.lo - 0.03) >= (q.hi - q.lo) * 0.8);
  const GAP = 0.08, key = (x, y) => Math.round(x / GAP) + ',' + Math.round(y / GAP), at = {};
  S.forEach(q => q.ends.forEach(([x, y]) => { (at[key(x, y)] = at[key(x, y)] || []).push({ q, x, y }); }));
  const corner = (q, [x, y]) => { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if ((at[key(x + a * GAP, y + b * GAP)] || []).some(o => o.q.v !== q.v && o.q.ly === q.ly && Math.hypot(o.x - x, o.y - y) <= GAP)) return true; return false; };
  const cutS = S.filter(q => q.shut || along(q) || corner(q, q.ends[0]) && corner(q, q.ends[1])); if (!cutS.length) return first;
  const byE = new Map(); cutS.forEach(q => { if (!byE.has(q.i)) byE.set(q.i, new Set()); byE.get(q.i).add(q.j); });
  const left = ents.flatMap((e, i) => { const c = byE.get(i); if (!c) return [e]; if (e.k === 'line') return [];
    const n = e.pts.length, out = []; for (let j = 0; j < (e.closed ? n : n - 1); j++) if (!c.has(j)) out.push({ k: 'line', ly: e.ly, a: e.pts[j], b: e.pts[(j + 1) % n], dash: e.dash }); return out; }), next = build(left);
  if (!next || !next.fx) return first;
  /* 器具の3方以上に、外した線があるか（真ん中から 1.8m まで） */
  const boxed = x => { const c = [(x.b[0] + x.b[2]) / 2, (x.b[1] + x.b[3]) / 2], d = new Set();
    cutS.forEach(q => { if (q.ly !== (x.ly || '')) return; const o = q.v ? c[1] : c[0], g = q.at - (q.v ? c[0] : c[1]); if (o > q.lo && o < q.hi && Math.abs(g) <= 1.8 && Math.abs(g) > 0.1) d.add((q.v ? 'v' : 'h') + (g > 0)); }); return d.size >= 3; };
  /* 便器は先が丸いので、手前の角が2つとも空く。流しの槽（四角と排水口）は4つの角が埋まるので、便器にしない */
  const round = x => { const b = x.b, C = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]], on = [0, 0, 0, 0], hit = (p, q) => C.forEach((c, i) => { const dx = q[0] - p[0], dy = q[1] - p[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((c[0] - p[0]) * dx + (c[1] - p[1]) * dy) / l)) : 0; if (Math.hypot(p[0] + dx * t - c[0], p[1] + dy * t - c[1]) <= 0.05) on[i] = 1; });
    left.forEach(e => { if ((e.ly || '') !== (x.ly || '')) return; const P = (e.k === 'line' ? [e.a, e.b] : e.k === 'circle' && e.ell ? e.ell : /^(poly|arc)$/.test(e.k) ? e.pts || [] : []).map(M); if (!P.length || P.some(p => p[0] < b[0] - 0.03 || p[0] > b[2] + 0.03 || p[1] < b[1] - 0.03 || p[1] > b[3] + 0.03)) return;
      for (let i = 1; i < P.length; i++) hit(P[i - 1], P[i]); if (e.closed) hit(P[P.length - 1], P[0]); });
    return on.some((v, i) => !v && !on[(i + 1) % 4]); };
  const MIS = /^(bath|slop|unknown)$/;     // 囲みと一緒に見て、便器を見間違えることがある種類
  const over = (a, b) => Math.min(a.b[2], b.b[2]) - Math.max(a.b[0], b.b[0]) > 0.02 && Math.min(a.b[3], b.b[3]) - Math.max(a.b[1], b.b[1]) > 0.02;
  const area = b => (b[2] - b[0]) * (b[3] - b[1]);
  /* 差し替えてよい組：浴槽などと見間違えた便器／便器の中にすっぽり入る物（タンクの手洗いなど）／囲みごと浴槽と見られた、ずっと小さい SK・洗面台・小便器（本物の浴槽の内側の線は、浴槽とほぼ同じ大きさ） */
  const swap = (o, x) => x.t === 'toilet' ? MIS.test(o.t) || o.t !== 'toilet' && o.b[0] >= x.b[0] - 0.03 && o.b[1] >= x.b[1] - 0.03 && o.b[2] <= x.b[2] + 0.03 && o.b[3] <= x.b[3] + 0.03 : o.t === 'bath' && area(x.b) <= area(o.b) * 0.6;
  /* 外した線が触れていた物（線でほかの物とつながって、見分けられなくなっていた） */
  const touched = x => cutS.some(q => q.ly === (x.ly || '') && (q.v ? q.at > x.b[0] - 0.03 && q.at < x.b[2] + 0.03 && q.lo < x.b[3] && q.hi > x.b[1] : q.at > x.b[1] - 0.03 && q.at < x.b[3] + 0.03 && q.lo < x.b[2] && q.hi > x.b[0]));
  /* 確かな差し替え：囲まれていた便器と、浴槽と見られていた囲みの中の物。これがあった図面だけ、ほかの巻き込まれた物も足す（洗面台は家具と形が似ているので、囲まれていた時だけ） */
  const KIND = /^(slop|urinal|counter|sink)$/, free = x => first.fx.every(o => !over(o, x) || swap(o, x));
  const sure = next.fx.filter(x => free(x) && (x.t === 'toilet' ? boxed(x) && round(x) : KIND.test(x.t) && boxed(x) && first.fx.some(o => over(o, x)))); if (!sure.length) return first;
  const add = [...sure, ...next.fx.filter(x => !sure.includes(x) && KIND.test(x.t) && free(x) && !sure.some(o => over(o, x)) && (boxed(x) || x.t !== 'counter' && touched(x)))];
  /* 同じ種類が重なる時は、囲みを外した方の形を使う */
  const kept = first.fx.filter(o => !add.some(x => over(o, x))), same = next.fx.filter(x => KIND.test(x.t) && boxed(x) && !add.includes(x) && !add.some(o => over(o, x)) && kept.some(o => over(o, x)) && kept.every(o => !over(o, x) || o.t === x.t));
  const fx = [...kept.filter(o => !same.some(x => over(o, x))), ...add, ...same].map((x, i) => ({ ...x, id: 'f' + (i + 1) }));
  return { ...first, fx };     // 図に薄く描く線などは、元の図面のまま
}
