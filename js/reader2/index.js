/* 新しい読み取りのまとめ役（画面に触らない）。段階1（図枠・表・表題欄）と段階2（文字）を順に回して、結果を1つにする。
 * 今の読み取りの結果（区画・器具）は書き換えない。返すのは「印」と「提案」だけ：
 *   regions・marks・stats：段階1（frame.js）
 *   names { 区画の i: 名前 }：名前の無い区画の中に、部屋らしい文字が直にあれば、その名前の提案（つないだ文字も使う）
 *   fxOut [{ k: 器具の番号, why }]：表題欄・表の中にある「器具」（会社のマークや表の線の見間違い）
 *   equip [{ name, model }]：表の中の、器具の名前と品番の組
 *   title { project, sheet, scale, date }：表題欄から読めた工事の名前・図面の名前・縮尺・日付
 *   text { total, joined, parts, kinds }：文字の数、つないだ数、種類ごとの数 */
import { STAIR_RE } from './patch.js';
import { analyze as analyzeFrame } from './frame.js';
import { isExcl } from './lines.js';
import { joinTexts, classify, equipment, titleInfo } from './text.js';

export const VER = 2;
const pip = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };

/* 探し直した区画（段階3）だけに使う印：外壁の外をぐるっと回る輪と、細い帯。どちらも決めきれない物として「保留」にする（部屋にもできる）
 *   輪：ほかの区画2つ以上をすっぽり囲み、囲まれた区画のまとまりが、どの辺からも 25cm 以上内側にある（便所とブースのように壁に付いている物は輪ではない）
 *   帯：細い方が 42cm 以下で、長さがその4倍以上 */
export function shapeMarks(faces, marks = {}) {
  const B = faces.filter(f => f && f.poly && f.poly.length >= 3).map(f => { const xs = f.poly.map(q => q[0]), ys = f.poly.map(q => q[1]); return { f, b: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }; });
  const out = {};
  B.forEach(a => {
    if (marks[a.f.i]) return;
    const w = a.b[2] - a.b[0], h = a.b[3] - a.b[1], lo = Math.min(w, h), hi = Math.max(w, h);
    if (lo <= 0.42 && hi >= lo * 4) { out[a.f.i] = { s: 'hold', type: 'strip', why: '細い帯です（見出しの帯や壁の厚みかもしれません）' }; return; }
    const kids = B.filter(c => c !== a && c.b[0] >= a.b[0] - 0.02 && c.b[1] >= a.b[1] - 0.02 && c.b[2] <= a.b[2] + 0.02 && c.b[3] <= a.b[3] + 0.02 && (c.b[2] - c.b[0]) * (c.b[3] - c.b[1]) < w * h * 0.9);
    if (kids.length < 2) return;
    const u = [Math.min(...kids.map(c => c.b[0])), Math.min(...kids.map(c => c.b[1])), Math.max(...kids.map(c => c.b[2])), Math.max(...kids.map(c => c.b[3]))];
    const inset = Math.min(u[0] - a.b[0], u[1] - a.b[1], a.b[2] - u[2], a.b[3] - u[3]);
    if (inset >= 0.25 && (u[2] - u[0]) * (u[3] - u[1]) >= w * h * 0.4) out[a.f.i] = { s: 'hold', type: 'ring', why: 'ほかの区画をぐるっと囲んでいます（建物の外まわりかもしれません）' };
  });
  return out;
}

export function analyzeAll({ segs = [], faces = [], texts = [], fixtures = [], doors = [], shapes = false, zones = [], stairs = [] } = {}) {
  const J = joinTexts(texts);
  const A = analyzeFrame({ segs, faces, texts: J.texts, fixtures, doors });
  if (shapes) { const M = shapeMarks(faces, A.marks);
    /* 寸法の数字がぎっしり並ぶ区画（3つ以上で、1㎡あたり 0.9 個以上）＝寸法線を書く所。建物の外まわりの輪が途中で切れて、上の決まりに当たらない物を拾う。部屋の中の寸法は、実際の5枚で 0.8 個まで */
    faces.forEach(f => { if (!f || !f.poly || f.poly.length < 3 || A.marks[f.i] || M[f.i] || !(f.area >= 3)) return; const n = J.texts.filter(t => /^[\d,]{2,7}$/.test(String(t.t)) && pip(t.x, t.y, f.poly)).length;
      if (n >= 3 && n >= f.area * 0.9) M[f.i] = { s: 'hold', type: 'ring', why: '寸法の数字がたくさん並んでいます（建物の外まわりの、寸法を書く所かもしれません）' }; });
    Object.assign(A.marks, M); A.stats.hold += Object.keys(M).length; A.stats.shapes = Object.keys(M).length;
    /* 小さい切れ端：1.3㎡ 未満で、部屋の名前も器具もドアも無い区画（窓のくぼみ・壁の中・柱の横など） */
    const near = (p, P) => P.some((a, i) => { const b = P[(i + 1) % P.length], dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0; return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t) < 0.15; });
    /* 器具の形は区画から抜けていることがあるので、区画の外枠に真ん中が入っているかで見る */
    const inBox = (x, P) => { const a = (x.b[0] + x.b[2]) / 2, b = (x.b[1] + x.b[3]) / 2, xs = P.map(q => q[0]), ys = P.map(q => q[1]); return a >= Math.min(...xs) && a <= Math.max(...xs) && b >= Math.min(...ys) && b <= Math.max(...ys); };
    const nook = f => { const P = f.poly, xs = P.map(q => q[0]), ys = P.map(q => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
      if (Math.min(x1 - x0, y1 - y0) > 0.9) return false;
      return [[x1, my, 1, 0], [x0, my, -1, 0], [mx, y1, 0, 1], [mx, y0, 0, -1]].some(([x, y, dx, dy]) => { for (let d = 0.1; d <= 3; d += 0.1) if (faces.some(g => g && g !== f && g.poly && g.poly.length >= 3 && pip(x + dx * d, y + dy * d, g.poly))) return false; return true; }); };
    faces.forEach(f => { if (!f || !f.poly || f.name || A.marks[f.i] || !(f.area < 1.3)) return;
      if (J.texts.some(t => classify(t.t) === 'room' && pip(t.x, t.y, f.poly)) || fixtures.some(x => x && x.b && x.t !== 'other' && inBox(x, f.poly)) || doors.some(d => d && (d.m || d.c) && (pip(...(d.m || d.c), f.poly) || near(d.c || d.m, f.poly)))) return;
      /* 窓ぎわのくぼみ：奥行 90cm 以下で、どこかの辺の向こう 3m に区画が1つも無い（外の壁に付いている）。据え付けの所なので対象外（かつが決めた・2026-12-24。どの図面でも） */
      if (nook(f)) { A.marks[f.i] = { s: 'out', type: 'nook', why: '窓ぎわ・外の壁ぎわの小さいくぼみです（据え付けの所と見て、工事の対象外にしています）' }; A.stats.out++; A.stats.nook = (A.stats.nook || 0) + 1; return; }
      A.marks[f.i] = { s: 'hold', type: 'small', why: '小さい区画で、部屋の名前・器具・ドアが見つかりません（窓のくぼみや壁の中かもしれません）' }; A.stats.hold++; A.stats.small = (A.stats.small || 0) + 1; }); }
  /* 階段室・エレベーター・PS・EPS は工事の対象外（かつが決めた・2026-12-24。どの図面でも）。ほかの部屋の名前も入っている区画は、つながって1つになっただけかもしれないので触らない */
  if (shapes) {
    const P = faces.filter(f => f && f.poly && f.poly.length >= 3).slice().sort((a, b) => a.area - b.area), hit = new Map(), nm = t => String(t).normalize('NFKC').replace(/\s+/g, '');
    J.texts.forEach(t => { const n = nm(t.t), k = /^(屋?[内外]?階段室?|階段・?踊り?場)$/.test(n) ? 'stair' : /^(EV|ELV|エレベーター?)$/i.test(n) ? 'ev' : /^(PS|EPS|PS[・\/,]EPS|EPS[・\/,]PS|パイプ(スペース|シャフト))$/i.test(n) ? 'ps' : ''; if (!k) return; const f = P.find(q => pip(t.x, t.y, q.poly)) || P.find(q => pip(t.x + 0.2, t.y + 0.1, q.poly)); if (f && !hit.has(f)) hit.set(f, k); });
    hit.forEach((k, f) => {
      if ((A.marks[f.i] || {}).s === 'out' || f.area > (k === 'ps' ? 10 : 40)) return;
      const kids = P.filter(g => g !== f && g.area < f.area * 0.9), all = J.texts.filter(t => classify(t.t) === 'room' && pip(t.x, t.y, f.poly) && !kids.some(g => pip(t.x, t.y, g.poly))).map(t => nm(t.t)).concat(f.name ? nm(f.name).split('・') : []);
      if (all.some(n => !STAIR_RE.test(n) && !/^E?PS/i.test(n))) return;
      if ((A.marks[f.i] || {}).s === 'hold') { A.stats.hold--; if (A.marks[f.i].type === 'small') A.stats.small--; }
      A.marks[f.i] = { s: 'out', type: k, why: { stair: '階段室です', ev: 'エレベーターです', ps: 'PS・EPS（配管・電気の通り道）です' }[k] + '（工事の対象外にしています）' }; A.stats.out++; A.stats[k] = (A.stats[k] || 0) + 1;
    });
    /* 階段の進む線（lines.js の stairPaths）が通っている、名前の無い区画＝階段・踊り場。広さが 線の長さ×3m より大きい所は、線が入口をかすめただけかもしれないので触らない */
    P.forEach(f => {
      const m = A.marks[f.i] || {}; if (!stairs.length || m.s === 'out' || f.name || J.texts.some(t => (classify(t.t) === 'room' && !STAIR_RE.test(nm(t.t)) || /^CH[=:≒]*[\d,]{4,5}$/i.test(nm(t.t))) && pip(t.x, t.y, f.poly))) return;
      const inside = Math.max(...stairs.map(L => L.reduce((n, s) => { const l = Math.hypot(s[2] - s[0], s[3] - s[1]), k = Math.max(1, Math.ceil(l / 0.05)); let c = 0; for (let i = 0; i < k; i++) { const u = (i + 0.5) / k; if (pip(s[0] + (s[2] - s[0]) * u, s[1] + (s[3] - s[1]) * u, f.poly)) c++; } return n + l * c / k; }, 0)));
      if (inside < 0.5 || f.area > inside * 3) return;
      if (m.s === 'hold') { A.stats.hold--; if (m.type === 'small') A.stats.small--; }
      A.marks[f.i] = { s: 'out', type: 'stair', why: '階段の進む向きの矢印が通っています（階段・踊り場と見て、工事の対象外にしています）' }; A.stats.out++; A.stats.stair = (A.stats.stair || 0) + 1;
    });
    /* 上下の階で同じ場所：PS・EPS・階段・EV は上から下まで通っているので、ほかの階で見つかった物と同じ位置・同じ大きさの、名前も器具も無い区画も対象外（かつが決めた・2026-12-24）。
     * 1枚に並べて描いた階どうしのずれは、ほかの区画も同じずれで3つ以上重なる時だけ本物と見る */
    const box = f => { const xs = f.poly.map(q => q[0]), ys = f.poly.map(q => q[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; };
    const B = P.filter(f => f.area >= 1.3).map(f => ({ f, b: box(f) })), near = (a, b, dx, dy, tol) => Math.abs(a[0] + dx - b[0]) <= tol && Math.abs(a[1] + dy - b[1]) <= tol && Math.abs(a[2] + dx - b[2]) <= tol && Math.abs(a[3] + dy - b[3]) <= tol;
    const src = B.filter(q => ['ps', 'stair', 'ev'].includes((A.marks[q.f.i] || {}).type)), memo = new Map();
    const same = (dx, dy) => { const key = Math.round(dx * 5) + ',' + Math.round(dy * 5); if (!memo.has(key)) memo.set(key, B.filter(a => B.some(b => b !== a && near(a.b, b.b, dx, dy, 0.25))).length); return memo.get(key); };
    B.forEach(q => {
      if (q.f.name || A.marks[q.f.i] || q.f.area > 40) return;
      if (J.texts.some(t => classify(t.t) === 'room' && pip(t.x, t.y, q.f.poly)) || fixtures.some(x => x && x.b && x.t !== 'other' && (x.b[0] + x.b[2]) / 2 > q.b[0] && (x.b[0] + x.b[2]) / 2 < q.b[2] && (x.b[1] + x.b[3]) / 2 > q.b[1] && (x.b[1] + x.b[3]) / 2 < q.b[3])) return;
      const m = src.find(a => { const w = a.b[2] - a.b[0], h = a.b[3] - a.b[1], W = q.b[2] - q.b[0], H = q.b[3] - q.b[1]; if (Math.abs(w - W) > 0.25 || Math.abs(h - H) > 0.25) return false;
        const dx = q.b[0] - a.b[0], dy = q.b[1] - a.b[1]; return Math.hypot(dx, dy) > 5 && same(dx, dy) - 1 >= 3; });
      if (!m) return; const k = A.marks[m.f.i].type;
      A.marks[q.f.i] = { s: 'out', type: k, why: 'ほかの階の同じ場所が' + { stair: '階段室', ev: 'エレベーター', ps: 'PS・EPS' }[k] + 'です（工事の対象外にしています）' }; A.stats.out++; A.stats[k] = (A.stats[k] || 0) + 1;
    });
  }
  /* 「工事対象外」と書いてある囲い（かつが決めた・2026-12-24。どの図面でも）：切り分けた囲い（zones）の中の区画と、その字がある、ほかの部屋の名前も天井高も無い区画 */
  if (shapes) {
    const P = faces.filter(f => f && f.poly && f.poly.length >= 3).slice().sort((a, b) => a.area - b.area), put = f => { const m = A.marks[f.i] || {}; if (m.s === 'out') return; if (m.s === 'hold') { A.stats.hold--; if (m.type === 'small') A.stats.small--; }
      A.marks[f.i] = { s: 'out', type: 'excl', why: '図面に「工事対象外」と書いてあります' }; A.stats.out++; A.stats.excl = (A.stats.excl || 0) + 1; };
    P.forEach(f => { const xs = f.poly.map(q => q[0]), ys = f.poly.map(q => q[1]), e = 0.15; if (zones.some(z => Math.min(...xs) >= z[0] - e && Math.min(...ys) >= z[1] - e && Math.max(...xs) <= z[2] + e && Math.max(...ys) <= z[3] + e)) put(f); });
    texts.forEach(t => { if (!isExcl(t.t)) return; const f = P.find(q => pip(t.x, t.y, q.poly)); if (!f || (A.marks[f.i] || {}).s === 'out' || f.name || J.texts.some(q => (classify(q.t) === 'room' && !isExcl(q.t) || /^CH[=:≒]*[\d,]{4,5}$/i.test(String(q.t).normalize('NFKC').replace(/\s+/g, ''))) && pip(q.x, q.y, f.poly))) return; put(f); });
  }
  const kinds = {}; J.texts.forEach(t => { const k = classify(t.t); kinds[k] = (kinds[k] || 0) + 1; });
  /* 名前の提案：印の無い・名前の無い区画に、部屋らしい文字が直に（中の小さい区画に入らずに）1〜2種類あれば */
  const names = {}, rooms = J.texts.filter(t => classify(t.t) === 'room');
  const F = faces.filter(f => f && f.poly && f.poly.length >= 3);
  F.forEach(f => {
    if (f.name || A.marks[f.i]) return;
    const kids = F.filter(g => g !== f && g.area < f.area * 0.9 && pip(g.poly.reduce((s, q) => s + q[0], 0) / g.poly.length, g.poly.reduce((s, q) => s + q[1], 0) / g.poly.length, f.poly));
    const inside = [...new Set(rooms.filter(t => pip(t.x, t.y, f.poly) && !kids.some(k => pip(t.x, t.y, k.poly))).map(t => t.t))];
    if (inside.length >= 1 && inside.length <= 2) names[f.i] = inside.join('・');
  });
  /* 表題欄・表の中の「器具」は器具ではない（会社のマークを洗面台と拾っていた） */
  const boxes = A.regions.filter(r => r.type === 'title' || r.type === 'table');
  const fxOut = [];
  fixtures.forEach((x, k) => {
    if (!x || !x.b || x.t === 'other') return;
    const cx = (x.b[0] + x.b[2]) / 2, cy = (x.b[1] + x.b[3]) / 2, r = boxes.find(q => cx >= q.box[0] && cx <= q.box[2] && cy >= q.box[1] && cy <= q.box[3]);
    if (r) fxOut.push({ k, t: x.t, why: r.type === 'title' ? '表題欄の中にあります（会社のマークなどの見間違い）' : '表の中にあります（表の線や文字の見間違い）' });
  });
  const equip = equipment(J.texts, A.regions.filter(r => r.type === 'table').map(r => r.box)).slice(0, 40);
  const title = titleInfo(J.texts, A.regions.filter(r => r.type === 'title').map(r => r.box));
  return { ...A, ver: VER, names, fxOut, equip, title, text: { total: texts.length, after: J.texts.length, joined: J.joined, parts: J.parts, kinds } };
}
