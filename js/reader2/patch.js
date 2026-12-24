/* 新しい読み取り：区画を探し直す時だけ、読み取りの部品の関数（rgCompute0）に足す決まり（画面に触らない）。
 * 部品のファイル（kaku-engine.html）は変えない。関数の文字を読んで、決まった場所に差し込んだ写しを作り、探し直しの間だけ使う（legacy.js）。
 * 差し込む場所が見つからない時は、その決まりだけ飛ばす（tests/reader2.test.mjs で、全部の場所が今の部品にあることを確かめる）。
 *   gap  入口をふさぐ見えない線を、斜めに引かない（gapOk）
 *   cut  少し（8度まで）傾いた見えない線は、縦・横の線と短い線に分けて引く＝区画のふちが斜めにならない
 *   room 部品が知らない部屋の名前（湯沸室など）がある小さい部屋を、となりの部屋に含めない
 *   join 傾いた見えない線（3度より大きい）で途中から切れた廊下を、1つに戻す（廊下の出っ張りとドア枠をつないだ線。0530 の4階）
 *        流し・洗面台・SK の下（台の所）を、その部屋に入れる（かつが決めた・2026-12-24。どの図面でも） */
import { gapOk } from './lines.js';
import { classify } from './text.js';

export const STAIR_RE = /階段|踊り?場|^EV$|^ELV$|エレベ/i;
const HOOKS = {
  gap: ['if(!okEnd(p,ux,uy)||!okEnd(q2,-ux,-uy))return;', s => s + 'if(!window.__kxH.gap(p,q2,ux,uy))return;'],
  cut: ['segs.push([p.x,p.y,q2.x,q2.y,1]);vadd++', () => 'segs.push(...window.__kxH.cut(p,q2));vadd++'],
  room: ['if(n.length>14||!ROOM_RE.test(n))return;const gx=', () => 'if(n.length>14||!(ROOM_RE.test(n)||window.__kxH.room(n)))return;const gx='],
  join: ['for(let l=1;l<=nl;l++){if(isOut(l)||root(l)!==l)continue;const a=cnt[l]*c*c;if(a>8||touches(l)', s => 'window.__kxH.join({lab,W,H,c,ox,oy,cnt,edge,root,parent,isOut,texts:(RG.texts||[]).map(t=>({t:t.t,x:t.x*M,y:t.y*M}))});' + s]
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
export function makeHooks({ wet = [] } = {}) {
  let tilted = [];
  return {
    gap: gapOk,
    mark: n => /^CH[=:≒]*\d{4}$/i.test(String(n).normalize('NFKC').replace(/[\s,]/g, '')),
    room: n => { const t = String(n).normalize('NFKC'); return classify(t) === 'room' && !STAIR_RE.test(t); },
    cut(p, q) {
      const w = Math.abs(q.x - p.x), h = Math.abs(q.y - p.y), lo = Math.min(w, h), hi = Math.max(w, h);
      if (lo < 0.005 || lo > hi * 0.142) return [[p.x, p.y, q.x, q.y, 1]];
      const hor = w > h, k = hor ? [q.x, p.y] : [p.x, q.y];
      if (lo > hi * 0.053 && hi >= 1.2) tilted.push(hor ? { at: [0.25, 0.5, 0.75].map(t => [p.x + (q.x - p.x) * t, p.y]), hor } : { at: [0.25, 0.5, 0.75].map(t => [p.x, p.y + (q.y - p.y) * t]), hor });
      return [[p.x, p.y, ...k, 1], [...k, q.x, q.y, 1]];
    },
    join({ lab, W, H, c, ox, oy, cnt, edge, root, parent, isOut, texts }) {
      const list = tilted; tilted = []; if (!list.length && !wet.length) return;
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
    }
  };
}
