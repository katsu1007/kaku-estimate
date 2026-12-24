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
export function makeHooks({ wet = [], mixed = false } = {}) {
  let tilted = [], size = null, cell = new Map(), kept = new Set();
  return {
    /* 10m のマスに分けてつながったかたまりを作り、線の数が全体の 0.5% より少ないかたまりを外す。外して広さが半分より小さくなる時だけ */
    trim(segs) {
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
      this.booth({ lab, W, H, c, ox, oy, cnt, root, parent, isOut, hasDoor, line, texts });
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
