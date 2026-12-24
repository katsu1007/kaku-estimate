/* 新しい読み取り：区画を探し直す時だけ、読み取りの部品の関数（rgCompute0）に足す決まり（画面に触らない）。
 * 部品のファイル（kaku-engine.html）は変えない。関数の文字を読んで、決まった場所に差し込んだ写しを作り、探し直しの間だけ使う（legacy.js）。
 * 差し込む場所が見つからない時は、その決まりだけ飛ばす（tests/reader2.test.mjs で、全部の場所が今の部品にあることを確かめる）。
 *   gap  入口をふさぐ見えない線を、斜めに引かない（gapOk）
 *   cut  少し（8度まで）傾いた見えない線は、縦・横の線と短い線に分けて引く＝区画のふちが斜めにならない
 *   room 部品が知らない部屋の名前（湯沸室など）がある小さい部屋を、となりの部屋に含めない
 *   join 傾いた見えない線（3度より大きい）で途中から切れた廊下を、1つに戻す（廊下の出っ張りとドア枠をつないだ線。0530 の4階） */
import { gapOk } from './lines.js';
import { classify } from './text.js';

export const STAIR_RE = /階段|踊り?場|^EV$|^ELV$|エレベ/i;
const HOOKS = {
  gap: ['if(!okEnd(p,ux,uy)||!okEnd(q2,-ux,-uy))return;', s => s + 'if(!window.__kxH.gap(p,q2,ux,uy))return;'],
  cut: ['segs.push([p.x,p.y,q2.x,q2.y,1]);vadd++', () => 'segs.push(...window.__kxH.cut(p,q2));vadd++'],
  room: ['if(n.length>14||!ROOM_RE.test(n))return;const gx=', () => 'if(n.length>14||!(ROOM_RE.test(n)||window.__kxH.room(n)))return;const gx='],
  join: ['for(let l=1;l<=nl;l++){if(isOut(l)||root(l)!==l)continue;const a=cnt[l]*c*c;if(a>8||touches(l)', s => 'window.__kxH.join({lab,W,H,c,ox,oy,cnt,root,parent,isOut,texts:(RG.texts||[]).map(t=>({t:t.t,x:t.x*M,y:t.y*M}))});' + s]
};

export function patchSource(src) {
  const missing = [];
  Object.entries(HOOKS).forEach(([k, [at, to]]) => { if (src.split(at).length === 2) src = src.replace(at, () => to(at)); else missing.push(k); });
  return { src, missing };
}

export function makeHooks() {
  let tilted = [];
  return {
    gap: gapOk,
    room: n => { const t = String(n).normalize('NFKC'); return classify(t) === 'room' && !STAIR_RE.test(t); },
    cut(p, q) {
      const w = Math.abs(q.x - p.x), h = Math.abs(q.y - p.y), lo = Math.min(w, h), hi = Math.max(w, h);
      if (lo < 0.005 || lo > hi * 0.142) return [[p.x, p.y, q.x, q.y, 1]];
      const hor = w > h, k = hor ? [q.x, p.y] : [p.x, q.y];
      if (lo > hi * 0.053 && hi >= 1.2) tilted.push(hor ? { at: [0.25, 0.5, 0.75].map(t => [p.x + (q.x - p.x) * t, p.y]), hor } : { at: [0.25, 0.5, 0.75].map(t => [p.x, p.y + (q.y - p.y) * t]), hor });
      return [[p.x, p.y, ...k, 1], [...k, q.x, q.y, 1]];
    },
    join({ lab, W, H, c, ox, oy, cnt, root, parent, isOut, texts }) {
      const list = tilted; tilted = []; if (!list.length) return;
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
    }
  };
}
