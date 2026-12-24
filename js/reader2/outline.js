/* 新しい読み取り：区画の形（外まわりの線）を作り直す（画面に触らない）。
 * 今の読み取りの部品は、小さい段（1〜2マス）をならす時に、すぐ隣の本当の角まで消してしまい、角が斜めに切れることがある。
 * ここでは「どこも 1.5 マスより動かさない」決まりで線を減らし、縦・横の線はまっすぐに戻す。
 * 広さ（area）は読み取りの部品がマスの数で出しているので変わらない。周りの長さ（peri）は形から出すので、角が切れない分だけ正しくなる。
 *   grid { W, H, c, ox, oy, lab, root }：読み取りの部品のマス目。parts：区画に入るまとまりの番号 */
const line = P => { const n = P.length; return P.filter((b, i) => { const a = P[(i - 1 + n) % n], c = P[(i + 1) % n]; return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) !== 0; }); };

export function traceLoop({ W, H, lab, root }, parts) {
  const S = new Set(parts), at = (x, y) => { if (x < 0 || y < 0 || x >= W || y >= H) return 0; const l = lab[y * W + x]; return l > 0 && S.has(root[l]) ? l : 0; };
  /* 階段の踏み板・機器の線で分かれた切れ端どうしは、間の線（3マスまで）を埋めて1つの形にする。
   * 両側が同じ切れ端の線（部屋の中に突き出した壁など）は埋めない＝両面の周りの長さが残る */
  const fill = new Set();
  if (S.size) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const l = at(x, y); if (!l) continue;
    for (const [dx, dy] of [[1, 0], [0, 1]]) for (let n = 1; n <= 4; n++) {
      const m = at(x + dx * n, y + dy * n);
      if (m) { if (m !== l) for (let k = 1; k < n; k++) fill.add((y + dy * k) * W + x + dx * k); break; }
      if (x + dx * n >= W || y + dy * n >= H || lab[(y + dy * n) * W + x + dx * n] > 0) break;
    }
  }
  const inn = (x, y) => at(x, y) > 0 || (x >= 0 && y >= 0 && x < W && y < H && fill.has(y * W + x));
  /* 1つの角から出る辺は、マスが斜めに触れている所では2本ある。両方覚えて、右（自分のマスの側）へ曲がる方を選ぶ。
   * 1本しか覚えないと、なぞるのが途中で切れて、初めの点まで斜めにつながってしまう */
  const K = W + 1, next = new Map(), put = (x, y, a, b) => { const k = y * K + x, o = next.get(k); if (o) o.push(b * K + a); else next.set(k, [b * K + a]); };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!inn(x, y)) continue;
    if (!inn(x, y - 1)) put(x + 1, y, x, y);
    if (!inn(x + 1, y)) put(x + 1, y + 1, x + 1, y);
    if (!inn(x, y + 1)) put(x, y + 1, x + 1, y + 1);
    if (!inn(x - 1, y)) put(x, y, x, y + 1);
  }
  let best = null, area = 0;
  for (const k0 of next.keys()) {
    while (next.get(k0).length) {
      const loop = []; let cur = k0, px = 0, py = 0;
      for (;;) {
        const o = next.get(cur); if (!o || !o.length) break;
        const x = cur % K, y = Math.floor(cur / K); let n = 0;
        if (o.length > 1 && loop.length) { const r = o.findIndex(q => q % K - x === py && Math.floor(q / K) - y === -px); if (r >= 0) n = r; }
        const to = o.splice(n, 1)[0]; loop.push([x, y]); px = to % K - x; py = Math.floor(to / K) - y; cur = to;
        if (cur === k0) break;
      }
      /* 長さではなく囲む広さで選ぶ（階段の踏み板の穴のまわりは、外まわりより長いことがある） */
      let ar = 0; loop.forEach((p, i) => { const q = loop[(i + 1) % loop.length]; ar += p[0] * q[1] - q[0] * p[1]; }); ar = Math.abs(ar);
      if (!best || ar > area) { best = loop; area = ar; }
    }
  }
  return best;
}

export function tidyLoop(raw, tol = 1.5) {
  const n = raw.length; if (n < 4) return raw;
  /* 初めの点は、左下のいちばん外の角。そこから一番遠い点で2つに分けて減らす */
  let s = 0; raw.forEach((p, i) => { if (p[0] + p[1] < raw[s][0] + raw[s][1]) s = i; });
  const R = raw.slice(s).concat(raw.slice(0, s), [raw[s]]);
  let far = 1; R.forEach((p, i) => { if (Math.hypot(p[0] - R[0][0], p[1] - R[0][1]) > Math.hypot(R[far][0] - R[0][0], R[far][1] - R[0][1])) far = i; });
  const keep = new Set([0, far, n]), st = [[0, far], [far, n]];
  while (st.length) {
    const [a, b] = st.pop(); if (b - a < 2) continue;
    const A = R[a], B = R[b], dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy); let m = -1, d = tol;
    for (let i = a + 1; i < b; i++) { const p = R[i], e = L ? Math.abs((p[0] - A[0]) * dy - (p[1] - A[1]) * dx) / L : Math.hypot(p[0] - A[0], p[1] - A[1]); if (e > d) { d = e; m = i; } }
    if (m > 0) { keep.add(m); st.push([a, m], [m, b]); }
  }
  const I = [...keep].sort((a, b) => a - b);
  /* 縦・横に近い辺は、元のふちが一番長く通っている位置でまっすぐにする */
  const E = []; for (let k = 0; k + 1 < I.length; k++) {
    const A = R[I[k]], B = R[I[k + 1]], dx = Math.abs(B[0] - A[0]), dy = Math.abs(B[1] - A[1]), ax = dy <= 2 && dx > dy ? 1 : dx <= 2 && dy > dx ? 0 : -1; let at = null;
    if (ax >= 0) { const c = new Map(); for (let i = I[k]; i < I[k + 1]; i++) if (R[i][ax] === R[i + 1][ax]) c.set(R[i][ax], (c.get(R[i][ax]) || 0) + 1); let m = 0; c.forEach((v, q) => { if (v > m) { m = v; at = q; } }); }
    E.push({ A, B, ax: at === null ? -1 : ax, at });
  }
  const out = [], put = (e, p) => e.ax === 1 ? [p[0], e.at] : e.ax === 0 ? [e.at, p[1]] : p;
  E.forEach((e, k) => { const f = E[(k + 1) % E.length], p = e.B;
    if (e.ax >= 0 && f.ax >= 0 && e.ax !== f.ax) out.push(e.ax === 1 ? [f.at, e.at] : [e.at, f.at]);
    else { const a = put(e, p), b = put(f, p); out.push(a); if (a[0] !== b[0] || a[1] !== b[1]) out.push(b); } });
  const r = line(out); return r.length >= 3 ? r : line(R.slice(0, -1));
}

export function facePoly(grid, f) {
  if (!grid || !f) return null;
  const raw = traceLoop(grid, f.parts || []); if (!raw || raw.length < 4) return null;
  return tidyLoop(raw).map(([x, y]) => [x * grid.c + grid.ox, y * grid.c + grid.oy]);
}
