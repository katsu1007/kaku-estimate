/* 新しい読み取り：区画を探し直す時だけ、読み取りの部品の関数（rgCompute0）に足す決まり（画面に触らない）。
 * 部品のファイル（kaku-engine.html）は変えない。関数の文字を読んで、決まった場所に差し込んだ写しを作り、探し直しの間だけ使う（legacy.js）。
 * 差し込む場所が見つからない時は、その決まりだけ飛ばす（tests/reader2.test.mjs で、全部の場所が今の部品にあることを確かめる）。
 *   trim 遠くに離れた線の切れ端を外す（600m 先の切れ端のせいで、マスが 11cm まで粗くなり、便所のブースがつぶれる図面があった）
 *   ends 見えない線は、壁らしい物（つながった線の大きさが 75cm 以上）の端からだけ引く。線の分けられない図面だけ。便器・流し・SK（細かい線が12本以上つながった小さい物）の端からは引かない
 *        壁を突き抜ける線も引かない
 *   gap  入口をふさぐ見えない線を、斜めに引かない（gapOk）
 *   cut  少し（8度まで）傾いた見えない線は、縦・横の線と短い線に分けて引く＝区画のふちが斜めにならない
 *   room 部品が知らない部屋の名前（湯沸室など）がある小さい部屋を、となりの部屋に含めない
 *   join 傾いた見えない線（3度より大きい）で途中から切れた廊下を、1つに戻す（廊下の出っ張りとドア枠をつないだ線。0530 の4階）
 *        流し・洗面台・SK の下（台の所）を、その部屋に入れる（かつが決めた・2026-12-24。どの図面でも） */
import { gapOk } from './lines.js';
import { classify } from './text.js';

export const STAIR_RE = /階段|踊り?場|^EV$|^ELV$|エレベ/i;
const HOOKS = {
  trim: ['{const gap=+RG.gap||0;let vadd=0;', s => 'window.__kxH.trim(segs);' + s],
  ends: ['const done=new Set();\n    ends.forEach(', s => 'window.__kxH.ends(segs);' + s],
  tiny: ['if(g2.cells*c*c<0.4)return;', () => 'const kp=window.__kxH.keep(r);if(g2.cells*c*c<(kp?0.25:0.4))return;'],
  tiny2: ['const a=sh.area;if(a<0.5)return;', () => 'const a=sh.area;if(a<(kp?0.3:0.5))return;'],
  gap: ['if(!okEnd(p,ux,uy)||!okEnd(q2,-ux,-uy))return;', s => s + 'if(!window.__kxH.gap(p,q2,ux,uy))return;'],
  cut: ['segs.push([p.x,p.y,q2.x,q2.y,1]);vadd++', () => 'segs.push(...window.__kxH.cut(p,q2));vadd++'],
  room: ['if(n.length>14||!ROOM_RE.test(n))return;const gx=', () => 'if(n.length>14||!(ROOM_RE.test(n)||window.__kxH.room(n)))return;const gx='],
  join: ['for(let l=1;l<=nl;l++){if(isOut(l)||root(l)!==l)continue;const a=cnt[l]*c*c;if(a>8||touches(l)', s => 'window.__kxH.join({lab,W,H,c,ox,oy,cnt,edge,root,parent,isOut,hasDoor,line,texts:(RG.texts||[]).map(t=>({t:t.t,x:t.x*M,y:t.y*M}))});' + s]
};

/* 部品の rgCompute（部屋の名前が建物の外にもれている時だけ、3.6m までの広い入口もふさいでやり直す）に足す決まり。
 *   mark 天井の高さ（CH=3013 など）が書いてある所も、部屋の目印にする（部屋の名前が無い図面があった） */
const OUTER = { mark: ['if(n.length>14||!ROOM_RE.test(n))return false;', () => 'if(n.length>14||!(ROOM_RE.test(n)||window.__kxH.mark(n)))return false;'] };
export const patchOuter = src => patchSource(src, OUTER);

export function patchSource(src, hooks = HOOKS) {
  const missing = [];
  Object.entries(hooks).forEach(([k, [at, to]]) => { if (src.split(at).length === 2) src = src.replace(at, () => to(at)); else missing.push(k); });
  return { src, missing };
}

const WET = /湯沸|給湯|便所|トイレ|洗面|化粧|手洗|厨房|キッチン|台所|WC|SK/i;
/* wet：[{ t, b: [x0, y0, x1, y1] }, …]（m。流し・洗面台・SK・小便器） */
export function makeHooks({ wet = [], mixed = false, add = [] } = {}) {
  let tilted = [], size = null, cell = new Map(), kept = new Set();
  return {
    /* 10m のマスに分けてつながったかたまりを作り、線の数が全体の 0.5% より少ないかたまりを外す。外して広さが半分より小さくなる時だけ */
    trim(segs) { this.trimFar(segs); add.forEach(s => segs.push([s[0], s[1], s[2], s[3], 0])); },     // add：「工事対象外」の囲いを切り分ける線（lines.js の exclZones）
    trimFar(segs) {
      const S = 10, m = new Map(), k = (a, b) => a + ',' + b, put = (x, y) => { const q = k(Math.floor(x / S), Math.floor(y / S)); m.set(q, (m.get(q) || 0) + 1); return q; };
      const at = segs.map(s => { const n = Math.max(1, Math.ceil(Math.hypot(s[2] - s[0], s[3] - s[1]) / S)), r = []; for (let i = 0; i <= n; i++) r.push(put(s[0] + (s[2] - s[0]) * i / n, s[1] + (s[3] - s[1]) * i / n)); return r; });
      const id = new Map(); let n = 0; m.forEach((_, q0) => { if (id.has(q0)) return; const st = [q0]; id.set(q0, ++n); while (st.length) { const [a, b] = st.pop().split(',').map(Number); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const q = k(a + i, b + j); if (m.has(q) && !id.has(q)) { id.set(q, n); st.push(q); } } } });
      if (n < 2) return; const num = new Array(n + 1).fill(0); at.forEach(r => { num[id.get(r[0])]++; });
      const ok = i => num[id.get(at[i][0])] >= segs.length * 0.005, area = L => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; L.forEach(s => { a = Math.min(a, s[0], s[2]); c = Math.max(c, s[0], s[2]); b = Math.min(b, s[1], s[3]); d = Math.max(d, s[1], s[3]); }); return (c - a) * (d - b); };
      const left = segs.filter((_, i) => ok(i)); if (!left.length || left.length === segs.length || area(left) > area(segs) / 2) return;
      segs.length = 0; left.forEach(s => segs.push(s));
    },
    /* 端どうし（2cm 以内）でつながった線をまとめて、そのまとまりの大きさ（縦横の長い方）を線ごとに覚える。細い方が 20cm までの物は、ブースの前板などの板なので、短くても壁と同じに扱う */
    ends(segs) {
      size = null; if (!mixed) return;   // 壁の線だけに絞れた図面では使わない（窓枠・柱の端も小さいまとまりなので、要る線まで消える）
      const T = 0.02, par = segs.map((_, i) => i), f = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; }, g = new Map();
      segs.forEach((s, i) => [[s[0], s[1]], [s[2], s[3]]].forEach(([x, y]) => { const a = Math.floor(x / T), b = Math.floor(y / T);
        for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) (g.get((a + u) + ',' + (b + v)) || []).forEach(q => { if (Math.hypot(q[0] - x, q[1] - y) <= T) par[f(i)] = f(q[2]); });
        const k = a + ',' + b; if (!g.has(k)) g.set(k, []); g.get(k).push([x, y, i]); }));
      const B = new Map(); segs.forEach((s, i) => { const r = f(i), b = B.get(r) || [1e9, 1e9, -1e9, -1e9]; B.set(r, [Math.min(b[0], s[0], s[2]), Math.min(b[1], s[1], s[3]), Math.max(b[2], s[0], s[2]), Math.max(b[3], s[1], s[3])]); });
      const num = new Map(); segs.forEach((_, i) => num.set(f(i), (num.get(f(i)) || 0) + 1));
      size = segs.map((_, i) => { const b = B.get(f(i)); if (num.get(f(i)) < 12) return 9; const lo = Math.min(b[2] - b[0], b[3] - b[1]), hi = Math.max(b[2] - b[0], b[3] - b[1]); return lo <= 0.2 && (hi >= 0.3 || (lo > 0.02 && hi >= lo * 2)) ? 9 : hi; });
      cell = new Map(); segs.forEach((s, i) => { if (Math.hypot(s[2] - s[0], s[3] - s[1]) < 0.25) return; const a0 = Math.floor(Math.min(s[0], s[2])), a1 = Math.floor(Math.max(s[0], s[2])), b0 = Math.floor(Math.min(s[1], s[3])), b1 = Math.floor(Math.max(s[1], s[3])); if ((a1 - a0 + 1) * (b1 - b0 + 1) > 4000) return;
        for (let a = a0; a <= a1; a++) for (let b = b0; b <= b1; b++) { const k = a + ',' + b; if (!cell.has(k)) cell.set(k, []); cell.get(k).push(s); } });
    },
    /* p から q へ引く線が、壁（3〜30cm 離れた平行な2本線）を突き抜けるか。線の両端 3cm は数えない */
    through(p, q) {
      const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy), hit = new Map(), seen = new Set();
      for (let a = Math.floor(Math.min(p.x, q.x)); a <= Math.max(p.x, q.x); a++) for (let b = Math.floor(Math.min(p.y, q.y)); b <= Math.max(p.y, q.y); b++) (cell.get(a + ',' + b) || []).forEach(s => {
        if (seen.has(s)) return; seen.add(s); const ex = s[2] - s[0], ey = s[3] - s[1], den = dx * ey - dy * ex, L = Math.hypot(ex, ey); if (Math.abs(den) < 0.9 * d * L) return;
        const t = ((s[0] - p.x) * ey - (s[1] - p.y) * ex) / den, u = ((s[0] - p.x) * dy - (s[1] - p.y) * dx) / den; if (u < -0.02 / L || u > 1 + 0.02 / L || t * d < 0.03 || (1 - t) * d < 0.03) return; hit.set(Math.round(t * d * 200), t * d); });
      const v = [...hit.values()].sort((a, b) => a - b); return v.some((a, i) => v.slice(i + 1).some(b => b - a >= 0.03 && b - a <= 0.3));
    },
    keep: l => kept.has(l),
    gap(p, q, ux, uy) {
      if (!gapOk(p, q, ux, uy)) return false; if (!size) return true; if (this.through(p, q)) return false;
      return [p, q].every(e => { const I = e.inc || []; if (!I.length) return true;
        return !I.every(o => size[o.si] < 0.75); });
    },
    mark: n => /^CH[=:≒]*\d{4}$/i.test(String(n).normalize('NFKC').replace(/[\s,]/g, '')),
    room: n => { const t = String(n).normalize('NFKC'); return classify(t) === 'room' && !STAIR_RE.test(t); },
    cut(p, q) {
      const w = Math.abs(q.x - p.x), h = Math.abs(q.y - p.y), lo = Math.min(w, h), hi = Math.max(w, h);
      if (lo < 0.005 || lo > hi * 0.142) return [[p.x, p.y, q.x, q.y, 1]];
      const hor = w > h, k = hor ? [q.x, p.y] : [p.x, q.y];
      if (lo > hi * 0.053 && hi >= 1.2) tilted.push(hor ? { at: [0.25, 0.5, 0.75].map(t => [p.x + (q.x - p.x) * t, p.y]), hor } : { at: [0.25, 0.5, 0.75].map(t => [p.x, p.y + (q.y - p.y) * t]), hor });
      return [[p.x, p.y, ...k, 1], [...k, q.x, q.y, 1]];
    },
    join({ lab, W, H, c, ox, oy, cnt, edge, root, parent, isOut, texts, hasDoor, line }) {
      const list = tilted; tilted = []; kept = new Set();
      const at = (x, y) => { const X = Math.floor((x - ox) / c), Y = Math.floor((y - oy) / c); return X < 0 || Y < 0 || X >= W || Y >= H ? 0 : lab[Y * W + X]; };
      const nameOf = new Map(); texts.forEach(t => { const n = String(t.t).normalize('NFKC').replace(/\s+/g, ''); if (classify(n) !== 'room') return; const l = at(t.x, t.y); if (l > 0) nameOf.set(l, (nameOf.get(l) || '') + n); });
      /* 線の両側（45cm 以内。平行に引かれた線どうしの細いすき間は飛ばす）が、3か所とも同じ区画の時だけ */
      const side = (v, s, mid) => { let r = 0; for (const [px, py] of v.at) { let g = 0; for (let d = c / 2; d <= 0.45 && !g; d += c / 2) { const l = at(px + (v.hor ? 0 : s * d), py + (v.hor ? s * d : 0)); if (l > 0 && cnt[l] * c * c >= 0.7) g = l; else if (l > 0) mid.add(l); } if (!g || r && g !== r) return 0; r = g; } return r; };
      const thin = l => { let x0 = W, x1 = -1, y0 = H, y1 = -1; for (let i = 0; i < W * H; i++) if (lab[i] === l) { const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return Math.min(x1 - x0, y1 - y0) * c < 1; };
      list.forEach(v => {
        const mid = new Set(), a = side(v, 1, mid), b = side(v, -1, mid); if (!a || !b || a === b || isOut(a) || isOut(b) || root(a) === root(b)) return;
        const [s, g] = cnt[a] <= cnt[b] ? [a, b] : [b, a], A = cnt[s] * c * c;
        /* 小さい方は 1.5〜6㎡・幅1m 以上で、部屋の名前が無い。大きい方は「廊下」 */
        if (A < 1.5 || A > 6 || nameOf.has(s) || !/廊下|通路/.test(nameOf.get(g) || '') || thin(s)) return;
        parent[root(s)] = root(g);
        mid.forEach(l => { if (!isOut(l) && !nameOf.has(l) && root(l) !== root(g)) parent[root(l)] = root(g); });       // 線と線の間の細い帯も同じ廊下
      });
      const wall = l => cnt[l] / Math.max(1, edge[l] / 2) * c < 0.25;                                               // 平均の幅が 25cm 未満＝壁の中（部屋を選ぶ時だけ使う。流しの台も、穴が抜けて細い輪になる）
      wet.forEach(({ t, b }) => {
        const [x0, y0, x1, y1] = b, inn = new Set(), ring = new Map(), e = 0.02;
        for (let x = x0 + c; x < x1; x += c) for (let y = y0 + c; y < y1; y += c) { const l = at(x, y); if (l > 0 && !isOut(l)) inn.add(l); }
        const hit = (x, y, dx, dy) => { for (let d = e; d <= e + 3 * c; d += c / 2) { const l = at(x + dx * d, y + dy * d); if (l > 0) { if (!isOut(l) && !inn.has(l)) ring.set(l, (ring.get(l) || 0) + 1); return; } } };
        for (let x = x0 + c; x < x1; x += c) { hit(x, y0, 0, -1); hit(x, y1, 0, 1); }
        for (let y = y0 + c; y < y1; y += c) { hit(x0, y, -1, 0); hit(x1, y, 1, 0); }
        const big = (m, ok) => { let r = 0, v = 0; m.forEach((n, l) => { if (n > v && ok(l)) { v = n; r = l; } }); return r; };
        const box = l => { let a0 = W, a1 = -1, b0 = H, b1 = -1; for (let i = 0; i < W * H; i++) if (lab[i] === l) { const x = i % W, y = (i / W) | 0; if (x < a0) a0 = x; if (x > a1) a1 = x; if (y < b0) b0 = y; if (y > b1) b1 = y; } return [a0, b0, a1, b1]; };
        /* 台：器具のまわりの、名前の無い 2.5㎡ 以下の所で、外枠の奥行が 25〜78cm・長さ 4.5m まで、器具の幅の半分以上が外枠に入っている。
         * SK は、まわりの余りが 55cm までの時だけ（それより広いのは SK のブース＝それだけで部屋）。壁の中は、外枠が大きいか細いので当たらない */
        const deckMemo = new Map(), isDeck = l => { if (deckMemo.has(l)) return deckMemo.get(l); let r = false;
          if (cnt[l] * c * c <= 2.5 && !nameOf.has(l)) { const q = box(l), w = (q[2] - q[0] + 1) * c, h = (q[3] - q[1] + 1) * c, lo = Math.min(w, h), hi = Math.max(w, h), X = ox + (q[0] + q[2] + 1) / 2 * c, Y = oy + (q[1] + q[3] + 1) / 2 * c;
            r = lo >= 0.25 && lo <= 0.78 && hi <= 4.5 && Math.min(X + w / 2, x1) - Math.max(X - w / 2, x0) > (x1 - x0) / 2 && Math.min(Y + h / 2, y1) - Math.max(Y - h / 2, y0) > (y1 - y0) / 2 && (t !== 'slop' || (w <= x1 - x0 + 0.55 && h <= y1 - y0 + 0.55)); }
          deckMemo.set(l, r); return r; };
        const own = new Set([...inn].filter(l => isDeck(l) || (q => ox + q[0] * c >= x0 - 0.05 && ox + q[2] * c <= x1 + 0.05 && oy + q[1] * c >= y0 - 0.05 && oy + q[3] * c <= y1 + 0.05)(box(l))));   // 器具の中（台ごと囲まれている時は台も）
        const deck = big(ring, isDeck), part = new Set(own); if (deck) part.add(deck);
        let room = 0; if (!part.size) return;
        if (!room) {
          /* 台の向こう（線1本だけをはさんだ所。壁は2本線なので、間のすき間が先に当たる）で、一番長く接している部屋。湯沸室・便所などの名前があれば、そちらを先に */
          const votes = new Map();
          part.forEach(l => { const q = box(l); for (let y = q[1]; y <= q[3]; y++) for (let x = q[0]; x <= q[2]; x++) { if (lab[y * W + x] !== l) continue;
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { let k = 1; while (k <= 3 && x + dx * k >= 0 && x + dx * k < W && y + dy * k >= 0 && y + dy * k < H && lab[(y + dy * k) * W + x + dx * k] === -2) k++; if (k < 2 || k > 3) continue; const X = x + dx * k, Y = y + dy * k; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const m = lab[Y * W + X]; if (m > 0 && !part.has(m) && !isOut(m)) votes.set(m, (votes.get(m) || 0) + 1); } } });
          const min = 0.3 / c, room1 = l => cnt[l] * c * c >= 0.8 && !wall(l) && !isDeck(l) && votes.get(l) >= min;
          room = big(votes, l => room1(l) && WET.test(nameOf.get(l) || '')) || big(votes, room1);
        }
        if (room) part.forEach(l => { if (root(l) !== root(room)) parent[root(l)] = root(room); });
      });
      if (mixed) this.passage({ lab, W, H, c, cnt, root, parent, isOut, line, nameOf, not: this.around({ lab, W, H, c, ox, oy, cnt, root, isOut, texts }) });   // 小さいブースを決める前に（割れた便所の片方を、ブースと間違えない）
      this.booth({ lab, W, H, c, ox, oy, cnt, root, parent, isOut, hasDoor, line, texts });
      if (mixed) this.under({ lab, W, H, c, ox, oy, cnt, edge, root, parent, isOut, line, texts, not: this.around({ lab, W, H, c, ox, oy, cnt, root, isOut, texts }) });
      if (!mixed) this.seam({ lab, W, H, c, cnt, root, parent, isOut, line, not: this.around({ lab, W, H, c, ox, oy, cnt, root, isOut, texts, big: false }) });     // 線の分けられない図面（④）では、外壁の外まわりの輪がつながって、中まで床になる
    },
    /* 要らない見えない線を消す：
     *   ・両側が同じ部屋の細いすき間（部屋の途中に引いた2本の見えない線の間）を、その部屋に入れる
     *   ・柱と柱の間のへこみ（手前が見えない線、奥 35cm までに壁）を、その部屋に入れる。奥の線のすぐ後ろ（7cm まで）に別の線があるのは窓・扉の枠。枠だけの所は入れない（壁が3割以上・50cm 以上ある時だけ）
     *   ・両側が同じ部屋になった見えない線のマスを、床に戻す */
    seam({ lab, W, H, c, cnt, root, parent, isOut, line, not = new Set() }) {
      if (!line) return;
      const n = cnt.length, B = Array.from({ length: n }, () => [W, H, -1, -1]), size = new Float64Array(n);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const l = lab[y * W + x]; if (l <= 0) continue; const b = B[l]; if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; size[root(l)] += c * c; }
      const room = l => l > 0 && !isOut(l) && !not.has(root(l)) && size[root(l)] >= 2;
      for (let l = 1; l < n; l++) { if (!cnt[l] || isOut(l) || root(l) !== l || kept.has(l) || size[l] > 2) continue;
        const b = B[l], w = b[2] - b[0] + 1, h = b[3] - b[1] + 1, hor = w >= h, len = hor ? w : h, dep = hor ? h : w; if (dep * c > 0.8 || len * c < 0.4) continue;
        const at = (i, j) => { const x = hor ? b[0] + i : b[0] + j, y = hor ? b[1] + j : b[1] + i; return x < 0 || y < 0 || x >= W || y >= H ? -1 : y * W + x; }, same = new Map(), back = new Map(), solid = new Map();
        /* s 向きに外へ（80cm まで）：見えない線と、その間の細い帯（部屋でない小さい所）を越えた先の部屋。本物の線に当たれば、その後ろ 7cm までに別の線があるか */
        const side = (i, j, s) => { const far = Math.round(0.8 / c); let k = j + s, g = 0;
          for (; g <= far; k += s, g++) { const q = at(i, k); if (q < 0) return null; const m = lab[q]; if (m === -2) { if (line[q] !== 2) break; continue; } if (g && room(m)) return { r: root(m), g }; if (!g || m <= 0 || isOut(m) || size[root(m)] > 2 || kept.has(root(m)) || not.has(root(m))) return null; }
          if (g > far) return null; for (let t = 0; t < 3; t++) { const q = at(i, k); if (q < 0) return null; if (lab[q] !== -2 || line[q] === 2) break; k += s; }
          for (let t = 0; t < Math.round(0.07 / c); t++) { const q = at(i, k + s * t); if (q < 0) return null; if (line[q] && line[q] !== 2) return { frame: true, g }; }
          for (let t = Math.round(0.07 / c); t <= Math.round(0.4 / c); t++) { const q = at(i, k + s * t); if (q < 0) return null; if (line[q] && line[q] !== 2) return { wall: true, g }; } return null; };     // 壁は厚みの分だけ後ろにもう1本ある。1本だけの線（開いている所の床の境目など）は壁と見ない
        for (let i = 0; i < len; i++) { let j0 = -1, j1 = -1; for (let j = 0; j < dep; j++) { const q = at(i, j); if (q >= 0 && lab[q] === l) { if (j0 < 0) j0 = j; j1 = j; } } if (j0 < 0) continue;
          const u = side(i, j0, -1), d = side(i, j1, 1); if (!u || !d) continue;
          if (u.r && d.r) { if (u.r === d.r && (j1 - j0 + 1 + u.g + d.g) * c <= 0.8) same.set(u.r, (same.get(u.r) || 0) + 1); } else if ((u.r || d.r) && (j1 - j0 + 1 + u.g + d.g) * c <= 0.42) { const m = u.r || d.r; back.set(m, (back.get(m) || 0) + 1); if (u.wall || d.wall) solid.set(m, (solid.get(m) || 0) + 1); } }
        const top = m => [...m].sort((p, q) => q[1] - p[1])[0] || [0, 0], S = top(same), A = top(back);
        const to = S[1] >= len * 0.8 ? S[0] : A[1] >= len * 0.8 && len * c >= 0.9 && solid.get(A[0]) >= Math.max(len * 0.3, 0.5 / c) && dep * c <= 0.38 ? A[0] : 0; if (to) { parent[l] = to; size[to] += size[l]; } }
      const fill = (N, L, at) => { for (let i = 0; i < N; i++) { let last = 0, from = -1, ok = false; for (let j = 0; j < L; j++) { const k = at(i, j), l = lab[k];
        if (l === -2) { if (from < 0) { from = j; ok = true; } if (line[k] !== 2) ok = false; continue; }
        if (l > 0 && last > 0 && from >= 0 && ok && j - from <= 3 && !isOut(l) && !not.has(root(l)) && root(l) === root(last)) for (let t = from; t < j; t++) { const q = at(i, t); lab[q] = last; line[q] = 0; cnt[last]++; }
        last = l; from = -1; } } };
      fill(W, H, (x, y) => y * W + x); fill(H, W, (y, x) => y * W + x);
    },
    /* 建物の外まわり・図枠の中など、部屋ではなさそうな所（床をまとめる相手にしない）：100㎡ より大きい／広さの 35% 以上ある別の区画を外枠の中に丸ごと含む／
     * 寸法の数字が3つ以上で 1㎡あたり 0.9 個以上。部屋でも当たることはあるが、その時は「まとめない」だけ */
    around({ lab, W, H, c, ox = 0, oy = 0, cnt, root, isOut, texts = [], big = true }) {
      const n = cnt.length, R = new Map(), res = new Set(), dims = new Map();
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const l = lab[y * W + x]; if (l <= 0) continue; const k = root(l); let b = R.get(k); if (!b) R.set(k, b = [x, y, x, y, 0]); if (x < b[0]) b[0] = x; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; b[4]++; }
      texts.forEach(t => { if (!/^[\d,]{2,7}$/.test(String(t.t).trim())) return; const X = Math.floor((t.x - ox) / c), Y = Math.floor((t.y - oy) / c), l = X < 0 || Y < 0 || X >= W || Y >= H ? 0 : lab[Y * W + X]; if (l > 0) dims.set(root(l), (dims.get(root(l)) || 0) + 1); });
      const L = [...R].filter(([k, b]) => k < n && !isOut(k) && b[4] * c * c >= 0.8);
      L.forEach(([k, a]) => { const A = a[4] * c * c, d = dims.get(k) || 0; if (big && A > 100 || d >= 3 && d / A >= 0.9 || L.some(([j, b]) => j !== k && b[4] >= a[4] * 0.35 && b[0] > a[0] && b[1] > a[1] && b[2] < a[2] && b[3] < a[3])) res.add(k); });
      return res;
    },
    /* 扉の無い広い通り抜けで分かれた床を、1つの部屋に戻す（線の分けられない図面だけ）。見えない線だけで仕切られた長さが 1.2m 以上、
     * または 85cm 以上で小さい方が 3㎡ 未満（普通の扉の幅と区別が付かないので、小さい方だけ）。名前が両方にある時は触らない */
    passage({ lab, W, H, c, cnt, root, parent, isOut, line, nameOf = new Map(), not = new Set() }) {
      const n = cnt.length, len = new Map(), size = new Float64Array(n), name = new Set();
      for (let l = 1; l < n; l++) { size[root(l)] += cnt[l] * c * c; if (nameOf.has(l)) name.add(root(l)); }
      const scan = (N, L, at) => { for (let i = 0; i < N; i++) { let last = 0, gap = 0, ok = true; for (let j = 0; j < L; j++) { const k = at(i, j), l = lab[k]; if (l === -2) { gap++; if (line[k] !== 2) ok = false; continue; }
        if (l > 0) { if (last > 0 && gap && gap <= 5 && ok) { const a = root(last), b = root(l); if (a !== b) { const q = Math.min(a, b) * n + Math.max(a, b); len.set(q, (len.get(q) || 0) + 1); } } last = l; } else last = 0; gap = 0; ok = true; } } };
      const hor = len; scan(W, H, (x, y) => y * W + x); const h = new Map(hor); len.clear(); scan(H, W, (y, x) => y * W + x);
      const best = new Map(len); h.forEach((v, q) => best.set(q, Math.max(v, best.get(q) || 0)));
      [...best].sort((a, b) => b[1] - a[1]).forEach(([q, v]) => { const a = root(Math.floor(q / n)), b = root(q % n), L = v * c; if (a === b || isOut(a) || isOut(b) || not.has(a) || not.has(b) || name.has(a) && name.has(b)) return;
        const lo = Math.min(size[a], size[b]); if (lo < 0.8 || !(L >= 1.2 || L >= 0.85 && lo < 3)) return;
        parent[b] = a; size[a] += size[b]; if (name.has(b)) name.add(a); });
    },
    /* 洗面台・小便器などの下（台の線で切れた小さい所）を、その部屋の床に入れる（かつが決めた・どの図面でも。器具を見分けられない図面のため）。
     * 0.6㎡ 以下・奥行 12cm 以上で、部屋の外枠の中（外へ出る時は、出る奥行が 35〜80cm の台だけ）にあり、線1本だけをはさんで部屋か台の続きに接している所。壁の厚み（4〜11cm）・窓や扉の枠（部屋の外枠の外）は当たらない */
    under({ lab, W, H, c, ox = 0, oy = 0, cnt, edge, root, parent, isOut, line, texts = [], not = new Set() }) {
      const n = cnt.length, B = Array.from({ length: n }, () => [W, H, -1, -1]), R = Array.from({ length: n }, () => [W, H, -1, -1]), size = new Float64Array(n), touch = new Map();
      const add = (b, x, y) => { if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; };
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const l = lab[y * W + x]; if (l > 0) { add(B[l], x, y); add(R[root(l)], x, y); size[root(l)] += c * c; } }
      /* 台の切れ端は奥行 12cm 以上、短い物（60cm まで）は 6cm 以上。板の厚み（平均の幅 5cm 未満）は入れない */
      /* 「カウンター」の字がある台（中か、すぐ外 30cm まで）は、奥行 25〜65cm・2㎡ まで入れる */
      const words = texts.filter(t => /カウンター/.test(String(t.t).normalize('NFKC'))), desk = new Set();
      if (words.length) for (let l = 1; l < n; l++) { if (!cnt[l] || isOut(l) || root(l) !== l || kept.has(l) || size[l] <= 0.3 || size[l] > 2) continue; const b = B[l], w = (b[2] - b[0] + 1) * c, h = (b[3] - b[1] + 1) * c, lo = Math.min(w, h);
        if (lo >= 0.25 && lo <= 0.65 && Math.max(w, h) >= lo * 2 && words.some(t => t.x > ox + b[0] * c - 0.3 && t.x < ox + b[2] * c + 0.3 && t.y > oy + b[1] * c - 0.3 && t.y < oy + b[3] * c + 0.3)) desk.add(l); }
      const small = l => { if (desk.has(l)) return true; const b = B[l], w = (b[2] - b[0] + 1) * c, h = (b[3] - b[1] + 1) * c, lo = Math.min(w, h), hi = Math.max(w, h); return cnt[l] > 0 && !isOut(l) && root(l) === l && !kept.has(l) && size[l] <= 0.6 && (lo >= 0.12 || lo >= 0.06 && hi <= 0.6) && cnt[l] / Math.max(1, edge[l] / 2) * c >= 0.05; };
      const S = new Set(); for (let l = 1; l < n; l++) if (small(l)) S.add(l);
      const hit = (a, b) => { if (!S.has(a)) return; if (!touch.has(a)) touch.set(a, new Map()); const m = touch.get(a); m.set(b, (m.get(b) || 0) + 1); };
      const scan = (N, L, at) => { for (let i = 0; i < N; i++) { let last = 0, gap = 0, ok = true; for (let j = 0; j < L; j++) { const k = at(i, j), l = lab[k]; if (l === -2) { gap++; if (line[k] === 2) ok = false; continue; }
        if (l > 0) { if (last > 0 && last !== l && gap && gap <= 3 && ok) { hit(last, l); hit(l, last); } last = l; } else last = 0; gap = 0; ok = true; } } };
      scan(W, H, (x, y) => y * W + x); scan(H, W, (y, x) => y * W + x);
      const e = Math.ceil(0.03 / c), inside = (b, r, a, l) => { const o = Math.max(r[0] - b[0], r[1] - b[1], b[2] - r[2], b[3] - r[3]); return o <= e || desk.has(l) && o * c <= 0.7 || a <= 0.3 && o * c >= 0.35 && o * c <= 0.8; }, box = R.map(b => b.slice());
      const room = new Set(); for (let l = 1; l < n; l++) if (cnt[l] && !isOut(l) && !not.has(root(l)) && (kept.has(root(l)) || cnt[l] * c * c >= 0.7 && cnt[l] / Math.max(1, edge[l] / 2) * c >= 0.25)) room.add(root(l));   // 壁の中（平均の幅 25cm 未満）には入れない
      for (let go = true; go;) { go = false; S.forEach(l => { let best = 0, v = 0; (touch.get(l) || new Map()).forEach((k, m) => { const r = root(m); if (S.has(r) || !room.has(r) || k * c < 0.1 || !inside(B[l], box[r], size[l], l)) return; if (k > v) { v = k; best = r; } });
        if (best) { parent[l] = best; S.delete(l); go = true; } }); }
    },
    /* 扉のある小さい囲い（便所のブース・SK・掃除道具入れ）：中に器具がいっぱいに描いてあると、まわりの床が細い輪になって「壁の中」と間違えられる。
     * 器具も足した形が、縦横とも 40cm 以上・4㎡ 以下のほぼ四角で、入口をふさぐ線が 40cm 以上付いていて、中の器具が 0.6㎡ までの物だけ、器具ごと1つの部屋にする */
    booth({ lab, W, H, c, ox = 0, oy = 0, cnt, root, parent, isOut, hasDoor, line, texts = [] }) {
      if (!line || !hasDoor) return; const n = cnt.length, bx = Array.from({ length: n }, () => [W, H, -1, -1]), dl = new Float64Array(n);
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x, l = lab[i]; if (l > 0) { const b = bx[l]; if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; }
        else if (line[i] === 2) { const s = new Set([lab[i - 1], lab[i + 1], lab[i - W], lab[i + W]]); s.forEach(m => { if (m > 0) dl[m]++; }); } }
      for (let l = 1; l < n; l++) {
        if (!cnt[l] || isOut(l) || root(l) !== l || !hasDoor[l] || dl[l] * c < 0.4) continue;
        const [x0, y0, x1, y1] = bx[l], w = x1 - x0 + 1, h = y1 - y0 + 1; if (Math.min(w, h) * c < 0.4 || w * h * c * c > 4 || w * h * c * c < 0.3) continue;
        /* 中の器具：外枠の中（壁にくっついて描いてあることがあるので 6cm までのはみ出しは許す）に収まる、0.6㎡ までの区画 */
        const e = Math.ceil(0.06 / c), inn = new Set(); for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const m = lab[y * W + x]; if (m > 0 && m !== l) inn.add(m); }
        let hole = 0, bad = false; inn.forEach(m => { const b = bx[m]; if (isOut(m) || root(m) !== m && root(m) !== l || b[0] < x0 - e || b[1] < y0 - e || b[2] > x1 + e || b[3] > y1 + e) { inn.delete(m); return; } if (cnt[m] * c * c > 0.6) bad = true; hole += cnt[m]; });
        if (bad || hole * c * c > 0.7 || cnt[l] < w * h * 0.35 || cnt[l] + hole < w * h * 0.6) continue;
        /* 器具が無い所は、名前の字（中か、すぐ外 30cm まで）がある時だけ（柱の横の切れ端を部屋にしない） */
        if (!inn.size && !texts.some(t => /道具|物入|収納|倉庫|SK|便所|トイレ/i.test(String(t.t).normalize('NFKC')) && t.x > ox + x0 * c - 0.3 && t.x < ox + x1 * c + 0.3 && t.y > oy + y0 * c - 0.3 && t.y < oy + y1 * c + 0.3)) continue;
        inn.forEach(m => { parent[m] = l; }); kept.add(l);
      }
    }
  };
}
