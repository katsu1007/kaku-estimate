/* 新しい読み取り（段階1：図枠・表）と採点のテスト。実行：node tests/reader2.test.mjs
 * 手で作った小さい図形で、「見つける」「見つけない」「決めきれない時は保留」を確かめる。実図面の確かめは tests/reader2/run.py */
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../js/reader2/frame.js';
import { score } from '../js/reader2/score.js';
import { joinTexts, classify, equipment, normalizeText, modelFor, titleInfo } from '../js/reader2/text.js';
import { analyzeAll } from '../js/reader2/index.js';

const rect = (x0, y0, x1, y1) => [[x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]];
const face = (i, x0, y0, x1, y1, area) => ({ i, no: i + 1, poly: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], area: area ?? (x1 - x0) * (y1 - y0) });
/* A3（420×297）を 1/100 で描いた図枠＝42m×29.7m。右下に表題欄の文字 */
const title = [{ t: '工事名称', x: 36, y: 1 }, { t: '図面名称', x: 36, y: 2 }, { t: 'SCALE', x: 40, y: 1 }, { t: 'DATE', x: 40, y: 2 }];
const sheet = () => ({ segs: rect(0, 0, 42, 29.7), texts: [...title], fixtures: [], doors: [],
  faces: [face(0, 0, 0, 42, 29.7, 1247), face(1, 5, 10, 9, 13), face(2, 9, 10, 13, 13), face(3, 13, 10, 17, 13)] });

test('図枠：表題欄の文字と用紙の比がそろえば、枠の内側そのものの区画を除外にする。中の部屋には印を付けない', () => {
  const A = analyze(sheet());
  assert.equal(A.stats.frames, 1);
  assert.equal(A.marks[0].s, 'out'); assert.equal(A.marks[0].type, 'frame');
  assert.match(A.marks[0].why, /表題欄の文字/);
  assert.deepEqual(Object.keys(A.marks), ['0']);
});

test('図枠の内側に、囲まれていない部屋の名前が直にあれば、除外にせず保留にする', () => {
  const d = sheet(); d.texts.push({ t: '事務室', x: 25, y: 20 });          // どの小さい区画にも入っていない所の部屋名
  const A = analyze(d);
  assert.equal(A.marks[0].s, 'hold'); assert.match(A.marks[0].why, /事務室/);
});

test('根拠が足りない大きい長方形（表題欄の文字も、並んだ枠も無い）は図枠と見ない', () => {
  const d = sheet(); d.texts = [];
  const A = analyze(d);
  assert.equal(A.stats.frames, 0); assert.deepEqual(A.marks, {});
});

test('大きい四角い部屋（体育館など）は、表題欄の文字が無いので図枠と見ない', () => {
  const A = analyze({ segs: rect(0, 0, 42, 29.7), texts: [{ t: '体育館', x: 20, y: 15 }], faces: [face(0, 0, 0, 42, 29.7)], fixtures: [], doors: [] });
  assert.deepEqual(A.marks, {});
});

test('表：罫線が6本以上そろい、図枠の辺に付いた表は強い根拠。中の文字が「洗面器」でも表の項目と見て除外。建物の部屋には触らない', () => {
  const d = sheet();
  for (let k = 0; k <= 9; k++) d.segs.push([34, 10 + k * 2, 42, 10 + k * 2]);          // 横の罫線10本（幅8m。右の辺が図枠に付く。上の端は y=28）
  d.segs.push([34, 10, 34, 28], [42, 10, 42, 28]);
  d.faces.push(face(10, 34, 10, 42, 12), face(11, 34, 12, 42, 14), face(12, 34, 14, 42, 16), face(13, 34, 28.2, 42, 29.5));
  d.texts.push({ t: '洗面器', x: 38, y: 13 });
  const A = analyze(d);
  assert.equal(A.stats.tables, 1);
  assert.equal(A.marks[10].s, 'out'); assert.equal(A.marks[12].s, 'out');
  assert.equal(A.marks[11].s, 'out'); assert.match(A.marks[11].why, /洗面器.*表の項目/);
  assert.equal(A.marks[13].s, 'out');                                                // 表の上の見出しの段（図枠の辺まで広げる）
  assert.equal(A.marks[1], undefined);
});

test('表：図枠の辺に付いていない表（根拠が1つ少ない）は、部屋らしい言葉が直にある区画を保留にとどめる', () => {
  const d = sheet();
  for (let k = 0; k <= 8; k++) d.segs.push([24, 10 + k * 2, 32, 10 + k * 2]);
  d.segs.push([24, 10, 24, 26], [32, 10, 32, 26]);
  d.faces.push(face(10, 24, 10, 32, 12), face(11, 24, 12, 32, 14));
  d.texts.push({ t: '洗面器', x: 28, y: 13 });
  const A = analyze(d);
  assert.equal(A.marks[10].s, 'out');
  assert.equal(A.marks[11].s, 'hold'); assert.match(A.marks[11].why, /洗面器/);
});

test('同じ幅で並んでいても、器具やドアがある並び（トイレのブースなど）は表と見ない', () => {
  const d = sheet();
  for (let k = 0; k <= 8; k++) d.segs.push([34, 10 + k * 2, 42, 10 + k * 2]);
  d.segs.push([34, 10, 34, 26], [42, 10, 42, 26]);
  d.faces.push(face(10, 34, 10, 42, 12), face(11, 34, 12, 42, 14));
  d.fixtures.push({ b: [37, 10.5, 38, 11.5] }); d.doors.push({ c: [35, 13] });
  const A = analyze(d);
  assert.equal(A.stats.tables, 0); assert.equal(A.marks[10], undefined); assert.equal(A.marks[11], undefined);
  assert.equal(A.stats.notTable.length, 1);                                          // 表と見なかった理由を残す
});

test('表題欄：図枠の下の辺に付いた細い帯に、表題欄の文字が3種類以上あれば、その中の区画を除外にする（建物の部屋には触らない）', () => {
  const d = sheet();
  d.segs.push([0, 3, 42, 3]);                                                        // 帯の上の線（下の辺から 3m ＝ 枠の高さの 10%）
  d.faces.push(face(20, 30, 0.2, 42, 2.8), face(21, 0.5, 0.2, 10, 2.8));
  d.doors.push({ c: [5, 1.5] });                                                     // 会社のマークの曲線がドアと見られた、という想定
  const A = analyze(d);
  assert.equal(A.stats.titles, 1);
  assert.equal(A.marks[20].s, 'out'); assert.equal(A.marks[20].type, 'title');
  assert.equal(A.marks[21].s, 'out');
  assert.equal(A.marks[1], undefined); assert.equal(A.marks[2], undefined);
});

test('図枠が無い図面（壁の線だけ）では、何も印を付けない', () => {
  const A = analyze({ segs: [...rect(0, 0, 8, 6), [4, 0, 4, 6]], texts: [{ t: '事務室', x: 2, y: 3 }], faces: [face(0, 0, 0, 4, 6), face(1, 4, 0, 8, 6)], fixtures: [], doors: [] });
  assert.deepEqual(A.marks, {}); assert.equal(A.stats.frames, 0);
});

test('空の入力でも落ちない', () => {
  assert.deepEqual(analyze().marks, {}); assert.deepEqual(analyze({ faces: [] }).regions, []);
});

test('採点：正しく拾えた・拾えなかった・無いのに作られた・広さの誤差・本当の部屋の除外を分けて数える', () => {
  const faces = [face(0, 0, 0, 4, 3), face(1, 4, 0, 8, 3), face(2, 10, 0, 12, 2), face(3, 20, 0, 30, 5), face(4, 40, 0, 41, 1)];
  const ans = { rooms: [{ name: '事務室', pt: [2, 1.5], area: 12.5 }, { name: '倉庫', pt: [5, 1], area: 12 }, { name: '休憩室', pt: [7, 2] }, { name: '便所', pt: [100, 100] }, { name: '表の中にされた部屋', pt: [25, 2] }],
    notRooms: [{ pt: [11, 1], type: '家具' }], unknown: [{ pt: [40.5, 0.5] }] };
  const S = score(faces, { 3: { s: 'out' } }, ans);
  assert.equal(S.ok, 1);                 // 事務室
  assert.equal(S.missed, 3);             // 倉庫と休憩室が同じ区画（分かれていない）＋便所（どの区画にも無い）
  assert.equal(S.spurious, 1);           // 家具の区画
  assert.deepEqual(S.spuriousKinds, { 家具: 1 });
  assert.equal(S.roomOut, 1);            // 本当の部屋を除外にした（重大）
  assert.deepEqual(S.areaErr, [{ name: '事務室', pct: -4 }]);   // (12−12.5)÷12.5
  assert.equal(score(faces, { 2: { s: 'hold' } }, ans).spurious, 0);   // 保留は「作られた区画」に数えない
});

test('文字：1文字ずつ等間隔に並んだ文字を言葉につなぐ（横書き・縦書き）。数字の並びと、同じ札のくり返しはつながない', () => {
  const ch = (s, x0, y, p) => [...s].map((c, k) => ({ t: c, x: x0 + k * p, y }));
  const T = [...ch('事務室', 10, 5, 0.35), ...ch('階段室', 30, 5, 0.35),                     // 同じ高さでも離れていれば別の言葉
    { t: '廊', x: 50, y: 10 }, { t: '下', x: 50, y: 9.6 },                                   // 縦書き
    { t: '12', x: 60, y: 1 }, { t: '34', x: 60.4, y: 1 },                                    // 寸法の数字
    { t: '4L', x: 70, y: 1 }, { t: '4L', x: 70.5, y: 1 }, { t: '4L', x: 71, y: 1 },          // 同じ札のくり返し
    { t: '応接室', x: 80, y: 1 }];
  const J = joinTexts(T);
  const got = J.texts.map(t => t.t);
  assert.ok(got.includes('事務室')); assert.ok(got.includes('階段室')); assert.ok(got.includes('廊下')); assert.ok(got.includes('応接室'));
  assert.ok(!got.includes('事務室階段室')); assert.ok(!got.includes('1234')); assert.equal(got.filter(s => s === '4L').length, 3);
  assert.equal(J.joined, 3); assert.equal(J.parts, 8);
  const j = J.texts.find(t => t.t === '事務室'); assert.equal(j.x, 10.35); assert.equal(j.from, 3);   // 言葉の真ん中に置く
});

test('文字：整える・種類に分ける', () => {
  assert.equal(normalizeText('ＣＳ２３２Ｂ　(TOTO)'), 'CS232B (TOTO)');
  assert.equal(normalizeText('\\U+2460プラン'), '①プラン');
  assert.equal(classify('CH:≒2340'), 'ch'); assert.equal(classify('工事名称'), 'title'); assert.equal(classify('1,835'), 'dim');
  assert.equal(classify('CS232B+SH232BA(TOTO)'), 'model'); assert.equal(classify('大便器'), 'item'); assert.equal(classify('事務室'), 'room'); assert.equal(classify('備考'), 'other');
});

test('文字：表の中の器具の名前と、同じ行の品番を組にする（表の外の文字は使わない）', () => {
  const T = [{ t: '大便器', x: 1, y: 5 }, { t: 'CS232B+SH232BA(TOTO)', x: 2.5, y: 5.02 }, { t: '小便器', x: 1, y: 4.3 }, { t: 'UFH507CR', x: 2.5, y: 4.3 }, { t: '紙巻器', x: 1, y: 3.6 },
    { t: '大便器', x: 20, y: 5 }, { t: 'XX999', x: 21, y: 5 }];
  assert.deepEqual(equipment(T, [[0, 0, 10, 10]]), [{ name: '大便器', model: 'CS232B+SH232BA(TOTO)' }, { name: '小便器', model: 'UFH507CR' }]);
});

test('まとめ：つないだ文字から区画の名前を提案する。表題欄の中の「器具」は器具ではないと見る', () => {
  const d = sheet();
  d.segs.push([0, 3, 42, 3]);
  [...'会議室'].forEach((c, k) => d.texts.push({ t: c, x: 6.3 + k * 0.35, y: 11.5 }));       // 区画1（5〜9 × 10〜13）の中に1文字ずつ
  d.fixtures.push({ t: 'counter', b: [4, 0.8, 6, 2.2] }, { t: 'toilet', b: [10, 11, 10.5, 11.8] });
  const A = analyzeAll(d);
  assert.equal(A.names[1], '会議室');
  assert.equal(A.text.joined, 1);
  assert.deepEqual(A.fxOut.map(o => [o.k, o.t]), [[0, 'counter']]);                         // 建物の中の便器はそのまま
  assert.equal(A.regions.filter(r => r.type === 'title').length, 1);
});

test('図面の設備機器の表から、器具の種類ごとの品番を選ぶ（水栓・便座などの付属品の行は使わない）', () => {
  const eq = [{ name: '大便器', model: 'CS232B+SH232BA(TOTO)' }, { name: 'ｳｫｼｭﾚｯﾄ', model: 'TCF6624(TOTO)' }, { name: '小便器', model: 'UFH507CR+TEA62ADS(TOTO)' },
    { name: '洗面', model: 'LS351C #NW1(TOTO)' }, { name: '洗面自動水栓', model: 'REAH03B1RS28SK(TOTO)' }, { name: '洗面カウンター', model: 'MLUA #NM1(TOTO)' }, { name: 'SK', model: 'SK322(TOTO)' }];
  assert.equal(modelFor('toilet', eq), 'CS232B+SH232BA(TOTO)');
  assert.equal(modelFor('urinal', eq), 'UFH507CR+TEA62ADS(TOTO)');
  assert.equal(modelFor('counter', eq), 'MLUA #NM1(TOTO)');
  assert.equal(modelFor('slop', eq), 'SK322(TOTO)');
  assert.equal(modelFor('bath', eq), ''); assert.equal(modelFor('toilet', []), '');
});

test('表題欄から工事の名前・図面の名前・縮尺・日付を読む（見出しの右、無ければ下。見出しの言葉は値にしない）', () => {
  const T = [{ t: '工事名称', x: 1, y: 3 }, { t: '○○ビル　3階便所改修工事', x: 4, y: 3.02 }, { t: '図面名称', x: 1, y: 2 }, { t: '平面図（計画）', x: 4, y: 2 },
    { t: 'SCALE', x: 1, y: 1 }, { t: '1/50 (A3)', x: 2.2, y: 0.95 }, { t: 'DATE', x: 6, y: 1 }, { t: '2026.10.31', x: 7.2, y: 0.95 }, { t: '承認', x: 9, y: 3 },
    { t: '工事名称', x: 50, y: 3 }, { t: '別の工事', x: 53, y: 3 }];                    // 表題欄の外
  const R = titleInfo(T, [[0, 0, 20, 4]]);
  assert.deepEqual(R.project, ['○○ビル 3階便所改修工事']); assert.deepEqual(R.sheet, ['平面図（計画）']);
  assert.deepEqual(R.scale, ['1/50 (A3)']); assert.deepEqual(R.date, ['2026.10.31']);
  assert.deepEqual(titleInfo([{ t: '工事名称', x: 1, y: 3 }, { t: '図面名称', x: 4, y: 3 }], [[0, 0, 20, 4]]).project, []);   // 右にあるのが別の見出しなら読まない
  assert.deepEqual(titleInfo([{ t: '工事名称', x: 1, y: 3 }, { t: '△△邸改修', x: 1.5, y: 2.2 }], [[0, 0, 20, 4]]).project, ['△△邸改修']);   // 下にある値
  const J = titleInfo([{ t: 'SCALE', x: 1, y: 1 }, { t: 'aoba', x: 2, y: 1 }, { t: '工事名称', x: 1, y: 3 }, { t: 'PROTECTED', x: 3, y: 3 }], [[0, 0, 20, 4]]);
  assert.deepEqual(J.scale, []); assert.deepEqual(J.project, []);                              // 形が合わない物は読まない
});

/* 段階3：線のまとまりの役割 */
import { groupRoles } from '../js/reader2/lines.js';
import { shapeMarks } from '../js/reader2/index.js';
test('線のまとまり：細かい線・寸法の線・表の線だけを外す。決め手の無い物は使う', () => {
  const segs = [];
  for (let i = 0; i < 4; i++) segs.push([0, i * 3, 9, i * 3, 0], [i * 3, 0, i * 3, 9, 0]);                 // 0：壁（長い線）
  for (let i = 0; i < 300; i++) segs.push([1 + i * 0.01, 1, 1 + i * 0.01 + 0.008, 1.005, 1]);              // 1：細かい線
  for (let i = 0; i < 4; i++) segs.push([i * 2, -1, i * 2 + 2, -1, 2]);                                    // 2：寸法の線（数字が付く）
  for (let i = 0; i < 6; i++) segs.push([20, i, 25, i, 3]);                                                // 3：表の線
  for (let i = 0; i < 5; i++) segs.push([30 + i, 0, 30 + i, 2, 4]);                                        // 4：使っていないまとまり
  const texts = [0, 1, 2, 3].map(i => ({ t: '2000', x: i * 2 + 1, y: -0.9 }));
  const R = groupRoles({ segs, groups: [{ on: true }, { on: true }, { on: true }, { on: true }, { on: false }], texts, regions: [{ type: 'table', box: [20, 0, 25, 5] }] });
  assert.deepEqual(R.off, { 1: 'tiny', 2: 'dim', 3: 'sheet' });
  const all = groupRoles({ segs: segs.filter(s => s[4] === 1), groups: [{ on: false }, { on: true }], texts: [], regions: [] });
  assert.deepEqual(all.off, {});                                                                            // 全部外れる時は何もしない
});
test('探し直した区画の印：外まわりの輪と細い帯は保留。壁に付いたブースを持つ便所は印なし', () => {
  const box = (i, a, b, c, d) => ({ i, area: (c - a) * (d - b), poly: [[a, b], [c, b], [c, d], [a, d]] });
  const M = shapeMarks([box(0, 0, 0, 10, 8), box(1, 1, 1, 9, 7), box(2, 1.2, 5.5, 2.4, 7), box(3, 2.6, 5.5, 3.8, 7), box(4, 0, 9, 6, 9.3)]);
  assert.equal(M[0].type, 'ring'); assert.equal(M[4].type, 'strip'); assert.equal(M[1], undefined); assert.equal(M[2], undefined);
});

/* 壁のまとまり・区画の形・器具の形（0530 の図面で見つけた原因ごとの確かめ。図面そのものは入れない） */
import { wallOnly } from '../js/reader2/lines.js';
import { tidyLoop } from '../js/reader2/outline.js';
import { findFixtures, rebuildBooths } from '../js/reader2/fixtures.js';
const wallSet = () => {
  const segs = [];
  for (let i = 0; i < 12; i++) segs.push([0, i * 3, 4, i * 3, 0], [0, i * 3 + 0.1, 4, i * 3 + 0.1, 0]);      // 0：2本線の壁
  for (let i = 0; i < 3000; i++) segs.push([20 + i * 0.01, 1, 20 + i * 0.01 + 0.05, 1.04, 1]);               // 1：細かい線（机と椅子）
  for (let i = 0; i < 3; i++) segs.push([10, i * 3, 14, i * 3, 2], [10, i * 3 + 0.1, 14, i * 3 + 0.1, 2]);   // 2：別のまとまりの間仕切り
  for (let i = 0; i < 9; i++) segs.push([0, 50 + i, 4, 50 + i, 3]);                                          // 3：1本線（説明の線）
  return segs;
};
test('壁のまとまり：名前ではなく2本線で見分ける。机と椅子の「壁」レイヤーは残さない', () => {
  const g = [{ on: true, layer: 'データ' }, { on: true, layer: '壁' }, { on: true, layer: '部屋' }, { on: true, layer: '説明' }];
  assert.deepEqual([...wallOnly(wallSet(), g)].sort(), [0, 2]);
  assert.equal(wallOnly(wallSet().filter(s => s[4] !== 1), g), null);                                        // 細かい線が混ざっていない図面では何もしない
});
test('区画の形：1マスの段の隣にある本当の角を消さない', () => {
  const cor = [[0, 0], [100, 0], [100, 60], [40, 60], [40, 61], [12, 61], [12, 100], [0, 100]], raw = [];
  cor.forEach((a, i) => { const b = cor[(i + 1) % cor.length], n = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]); for (let k = 0; k < n; k++) raw.push([a[0] + (b[0] - a[0]) / n * k, a[1] + (b[1] - a[1]) / n * k]); });
  const P = tidyLoop(raw);
  P.forEach((a, i) => { const b = P[(i + 1) % P.length]; assert.ok(a[0] === b[0] || a[1] === b[1], '斜めの辺がない'); });
  assert.equal(P.length, 6);
});
test('器具の形：流し・SK・便所の外の丸は判定保留', () => {
  const L = (x0, y0, x1, y1) => ({ k: 'line', ly: 'A', a: [x0, y0], b: [x1, y1] }), arc = (cx, cy, r, a0) => ({ k: 'arc', ly: 'A', c: [cx, cy], r, sweep: 90, pts: [0, 45, 90].map(d => [cx + r * Math.cos((a0 + d) * Math.PI / 180), cy + r * Math.sin((a0 + d) * Math.PI / 180)]) });
  const rr = (x, y, w, h) => { const r = 50; return [L(x + r, y, x + w - r, y), L(x + w, y + r, x + w, y + h - r), L(x + r, y + h, x + w - r, y + h), L(x, y + r, x, y + h - r), arc(x + r, y + r, r, 180), arc(x + w - r, y + r, r, 270), arc(x + w - r, y + h - r, r, 0), arc(x + r, y + h - r, r, 90), { k: 'circle', ly: 'A', c: [x + w / 2, y + 100], r: 30 }]; };
  const ents = [...rr(0, 0, 440, 700), ...rr(2000, 0, 500, 470), { k: 'circle', ly: 'A', c: [9000, 9000], r: 230 }, { k: 'circle', ly: 'B', c: [5000, 5000], r: 230 }];
  const R = findFixtures({ ents, layers: ['A'], faces: [], walls: [[-1, -0.05, 4, -0.05]] });
  assert.deepEqual(R.map(x => x.t).sort(), ['sink', 'slop', 'unknown']);
  assert.equal(R.find(x => x.t === 'sink').back, 'S');
});
test('洗面台：1つの台に並んだボウルは1台。仕切りがある・壁1本だけの時は別々', () => {
  const L = (x0, y0, x1, y1) => ({ k: 'line', ly: 'A', a: [x0, y0], b: [x1, y1] }), C = (x, y) => ({ k: 'circle', ly: 'A', c: [x, y], r: 230 });
  const run = (...e) => findFixtures({ ents: [C(400, 300), C(1200, 300), ...e], layers: ['A'], faces: [{ i: 1, name: '便所', area: 9, poly: [[-1, -1], [3, -1], [3, 3], [-1, 3]] }] });
  const back = L(-500, 0, 2500, 0), front = L(0, 600, 1650, 600);
  const one = run(back, front);
  assert.equal(one.length, 1); assert.equal(one[0].t, 'counter'); assert.equal(one[0].bowls, 2); assert.deepEqual(one[0].b, [0, 0, 1.65, 0.6]);
  assert.equal(run(back, front, L(800, 0, 800, 600)).length, 2);
  assert.equal(run(back).length, 2);
});

/* 斜めの区画を直した決まり（2026-12-24・0530 で見つけた原因ごと） */
import fs from 'node:fs';
import { crossMarks, gapOk } from '../js/reader2/lines.js';
import { traceLoop } from '../js/reader2/outline.js';
import { patchSource, makeHooks } from '../js/reader2/patch.js';
import { analyzeAll as analyzeAll2 } from '../js/reader2/index.js';
test('差し込む場所が、今の読み取りの部品に全部ある', () => {
  const src = fs.readFileSync(new URL('../js/kaku-engine.html', import.meta.url), 'utf8');
  const r = patchSource(src.slice(src.indexOf('function rgCompute0('), src.indexOf('function rgRender(')));
  assert.deepEqual(r.missing, []);
  new Function(r.src);
});
test('×印だけを外す。1本だけの斜めの線は残す', () => {
  assert.deepEqual(crossMarks([[0, 0, 4, 10], [0.1, 10, 4.05, 0], [20, 0, 24, 10], [0, 0, 4, 0]]).sort(), [0, 1]);
});
test('見えない線：少しの傾きは縦横に分けて引く。大きい斜めは、壁と平行・直角の時だけ', () => {
  const H = makeHooks();
  assert.deepEqual(H.cut({ x: 0, y: 0 }, { x: 1.5, y: 0.1 }), [[0, 0, 1.5, 0, 1], [1.5, 0, 1.5, 0.1, 1]]);
  assert.equal(gapOk({ inc: [] }, { inc: [] }, 0.8, 0.6), false);
  assert.equal(gapOk({ inc: [{ L: 2, dx: -0.6, dy: 0.8 }] }, { inc: [] }, 0.8, 0.6), true);
  assert.equal(H.room('湯沸室'), true); assert.equal(H.room('階段室'), false);
});
test('なぞり：角どうしが触れる所で切れない・踏み板の線で分かれた形は1つにする', () => {
  const grid = rows => { const H = rows.length, W = rows[0].length, lab = new Int32Array(W * H); rows.forEach((r, y) => [...r].forEach((ch, x) => { lab[y * W + x] = ch === '.' ? 0 : ch === '#' ? -2 : +ch; })); return { W, H, lab, root: [0, 1, 2, 3] }; };
  const step = L => L.every((p, i) => { const q = L[(i + 1) % L.length]; return Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) === 1; });
  const area = L => Math.abs(L.reduce((s, p, i) => { const q = L[(i + 1) % L.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
  const a = traceLoop(grid(['......', '.1111.', '.1##1.', '.1#1#.', '.1111.', '......']), [1]); assert.ok(step(a));
  const b = traceLoop(grid(['......', '.1111.', '.####.', '.2222.', '......']), [1, 2]); assert.ok(step(b)); assert.equal(area(b), 12);
});
test('階段室・EV は工事の対象外。ほかの部屋の名前もある区画は触らない', () => {
  const sq = (i, x, w) => ({ i, name: '', area: w * 4, poly: [[x, 0], [x + w, 0], [x + w, 4], [x, 4]] });
  const A = analyzeAll2({ shapes: true, faces: [sq(1, 0, 4), sq(2, 10, 2), sq(3, 20, 5)], texts: [{ t: '階段室', x: 1, y: 1 }, { t: 'ＥＶ', x: 11, y: 1 }, { t: '階段室', x: 21, y: 1 }, { t: '事務室', x: 23, y: 3 }] });
  assert.equal(A.marks[1].type, 'stair'); assert.equal(A.marks[2].type, 'ev'); assert.equal((A.marks[3] || {}).s, undefined);
});
test('PS・EPS と、外の壁ぎわの浅いくぼみは対象外。部屋に囲まれた小さい所は決めない', () => {
  const R = (i, x, y, w, h) => ({ i, name: '', area: w * h, poly: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] });
  const A = analyzeAll2({ shapes: true, texts: [{ t: 'ＥＰＳ', x: 1, y: 11 }, { t: 'PS', x: -0.1, y: 14 }], faces: [R(1, 0, 0, 8, 8), R(2, 8.1, 2, 0.5, 1.6), R(3, 0, 10, 3, 1.5), R(4, 0, 13, 1, 2), R(5, 3.2, 10, 0.6, 1), R(6, 4, 10, 4, 5), R(7, 3.2, 8.2, 0.7, 1.5), R(8, 3.2, 11.2, 0.6, 3)] });
  assert.equal(A.marks[2].type, 'nook'); assert.equal(A.marks[3].type, 'ps'); assert.equal(A.marks[4].type, 'ps'); assert.equal(A.marks[5].type, 'small'); assert.equal(A.marks[5].s, 'hold');
});
test('流しの下：穴の抜けた台も湯沸室に入れる。壁の向こうの倉庫には入れない', () => {
  const c = 0.05, W = 100, H = 40, lab = new Int32Array(W * H).fill(-2), put = (l, x0, y0, x1, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) lab[y * W + x] = l; };
  put(1, 1, 1, 39, 39); put(2, 40, 1, 42, 39); put(3, 43, 8, 55, 32); put(-2, 45, 12, 53, 26); put(4, 46, 13, 52, 25); put(5, 56, 1, 98, 39);   // 倉庫・壁の中・台・流し・湯沸室
  const cnt = [0, 0, 0, 0, 0, 0], parent = [0, 1, 2, 3, 4, 5]; lab.forEach(l => { if (l > 0) cnt[l]++; });
  const root = l => { while (parent[l] !== l) l = parent[l]; return l; };
  makeHooks({ wet: [{ t: 'sink', b: [2.25, 0.6, 2.65, 1.3] }] }).join({ lab, W, H, c, ox: 0, oy: 0, cnt, edge: [0, 150, 80, 116, 36, 160], root, parent, isOut: () => false, texts: [{ t: '倉庫', x: 1, y: 1 }, { t: '湯沸室', x: 4, y: 1 }] });
  assert.equal(root(3), 5); assert.equal(root(4), 5); assert.equal(root(2), 2); assert.equal(root(1), 1);
});
test('上下の階で同じ場所：ほかの階が PS なら、文字の無い所も対象外。場所が違う同じ大きさの部屋は触らない', () => {
  const R = (i, x, y, w, h, name = '') => ({ i, name, area: w * h, poly: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] });
  const plan = (n, x) => [R(n, x, 0, 6, 5, '事務室'), R(n + 1, x + 7, 0, 3, 5, '倉庫'), R(n + 2, x, 6, 4, 3, '会議室'), R(n + 3, x + 5, 6, 1, 1.5)];
  const A = analyzeAll2({ shapes: true, faces: [...plan(1, 0), ...plan(11, 45), R(20, 8, 6, 1, 1.5)], texts: [{ t: 'PS', x: 50.2, y: 7 }] });
  assert.equal(A.marks[14].type, 'ps'); assert.equal(A.marks[4].type, 'ps'); assert.equal(A.marks[20], undefined);
});
test('寸法の数字がぎっしり並ぶ区画は保留（建物の外まわり）。広い部屋に寸法が少しあるだけなら触らない', () => {
  const R = (i, x, y, w, h) => ({ i, name: '', area: w * h, poly: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] }), D = (x, y) => ({ t: '1,350', x, y });
  const A = analyzeAll2({ shapes: true, faces: [R(1, 0, 0, 4, 1), R(2, 0, 5, 5, 5)], texts: [D(0.5, 0.5), D(1.5, 0.5), D(2.5, 0.5), D(3.5, 0.5), D(1, 6), D(2, 7), D(3, 8), D(4, 9)] });
  assert.equal(A.marks[1].type, 'ring'); assert.equal(A.marks[1].s, 'hold'); assert.equal(A.marks[2], undefined);
});
import { patchOuter, makeHooks as hooks2 } from '../js/reader2/patch.js';
test('天井の高さの字も部屋の目印：部品に差し込む場所が残っていて、寸法の数字は目印にしない', () => {
  const src = fs.readFileSync(new URL('../js/kaku-engine.html', import.meta.url), 'utf8'), i = src.indexOf('function rgCompute(){'), r = patchOuter(src.slice(i, src.indexOf('function rgCompute0', i)));
  assert.deepEqual(r.missing, []); const h = hooks2();
  assert.equal(h.mark('CH=3013'), true); assert.equal(h.mark('CH:≒2340'), true); assert.equal(h.mark('CH2567'), true); assert.equal(h.mark('3,013'), false); assert.equal(h.mark('CHECK'), false);
});
test('壁と同じレイヤーの、色だけ違う少しの線（変更する扉の枠）は残す。別のレイヤーの家具は外す', () => {
  const g = [{ on: true, layer: 'データ' }, { on: true, layer: '壁' }, { on: true, layer: '部屋' }, { on: true, layer: '説明' }, { on: true, layer: 'データ' }], base = wallSet(), n = g.length - 1;
  const keep = wallOnly([...base, ...Array.from({ length: 10 }, (_, k) => [50 + k, 50, 50 + k + 0.3, 50, n])], g);
  assert.ok(keep.has(0)); assert.ok(keep.has(n)); assert.ok(!keep.has(1)); assert.ok(!keep.has(3));
});
test('小さいブース：便器のまわりの細い床を、便器ごと1つの部屋にする。入口の無い囲い・器具も名前も無い切れ端は触らない', () => {
  const c = 0.05, W = 100, H = 40, run = (door, inner, texts = []) => {
    const lab = new Int32Array(W * H).fill(-2), line = new Uint8Array(W * H).fill(1), put = (l, x0, y0, x1, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) lab[y * W + x] = l; };
    put(1, 5, 5, 26, 25); if (inner) { put(-2, 8, 9, 22, 18); put(2, 9, 10, 21, 17); } if (door) for (let x = 8; x < 20; x++) line[4 * W + x] = 2;
    const cnt = [0, 0, 0], parent = [0, 1, 2]; lab.forEach(l => { if (l > 0) cnt[l]++; }); const root = l => { while (parent[l] !== l) l = parent[l]; return l; };
    const K = makeHooks(); K.booth({ lab, W, H, c, cnt, root, parent, isOut: () => false, hasDoor: [0, door ? 1 : 0, 0], line, texts }); return [root(2), K.keep(1)];
  };
  assert.deepEqual(run(true, true), [1, true]); assert.deepEqual(run(false, true), [2, false]);
  assert.equal(run(true, false)[1], false); assert.equal(run(true, false, [{ t: '清掃道具入れ', x: 0.7, y: 1.4 }])[1], true);
});
test('遠くに離れた線の切れ端は外す。近くの線や、離れた別の図は残す', () => {
  const K = makeHooks(), A = Array.from({ length: 400 }, (_, i) => [i % 20, 0, i % 20, 5]), a = [...A, [40, -600, 13, -600]]; K.trim(a); assert.equal(a.length, 400);
  const b = [...A, ...A.map(s => [s[0], s[1] - 600, s[2], s[3] - 600])]; K.trim(b); assert.equal(b.length, 800);
});
test('入口の線：分けられない図面では、便器の細かい線の端から引かない。壁だけに絞れた図面では今まで通り', () => {
  const S = Array.from({ length: 16 }, (_, i) => { const a = i * Math.PI / 8, b = a + Math.PI / 8; return [0.2 * Math.cos(a), 0.2 * Math.sin(a), 0.2 * Math.cos(b), 0.2 * Math.sin(b)]; }).concat([[1, 0, 3, 0]]);
  const e = si => ({ x: si ? 1 : 0.2, y: 0, inc: [{ si, dx: 1, dy: 0, L: 0.1 }], caps: [] }), ok = mixed => { const K = makeHooks({ mixed }); K.ends(S); return K.gap(e(0), e(16), 1, 0); };
  assert.equal(ok(true), false); assert.equal(ok(false), true);
});
test('台の下：洗面台で切れた小さい所を部屋の床に入れる。壁の中・板の厚み・建物の外まわりには入れない', () => {
  const c = 0.02, W = 200, H = 150, lab = new Int32Array(W * H).fill(-2), line = new Uint8Array(W * H).fill(1), put = (l, x0, y0, x1, y1) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) lab[y * W + x] = l; };
  put(1, 10, 10, 190, 100); put(-2, 59, 69, 121, 100); put(2, 60, 70, 90, 99); put(3, 91, 70, 120, 99); put(4, 10, 102, 190, 104); put(5, 10, 105, 190, 145); put(6, 60, 106, 90, 135);
  const cnt = Array(7).fill(0), parent = [0, 1, 2, 3, 4, 5, 6], edge = [0, 700, 118, 118, 364, 440, 118]; lab.forEach(l => { if (l > 0) cnt[l]++; }); const root = l => { while (parent[l] !== l) l = parent[l]; return l; };
  makeHooks({ mixed: true }).under({ lab, W, H, c, cnt, edge, root, parent, isOut: () => false, line, not: new Set([5]) });
  assert.equal(root(2), 1); assert.equal(root(3), 1); assert.equal(root(4), 4); assert.equal(root(6), 6);
});
test('通り抜け：扉の無い広い所で割れた床は1つに戻す。扉の幅・本物の線・名前が両方にある所は戻さない', () => {
  const run = (open, virt = 2, names = []) => { const c = 0.05, W = 100, H = 60, lab = new Int32Array(W * H).fill(-2), line = new Uint8Array(W * H).fill(1), n = Math.round(open / c);
    for (let y = 1; y < 59; y++) for (let x = 1; x < 99; x++) if (x !== 50) lab[y * W + x] = x < 50 ? 1 : 2; for (let y = 5; y < 5 + n; y++) line[y * W + 50] = virt;
    const cnt = [0, 0, 0], parent = [0, 1, 2]; lab.forEach(l => { if (l > 0) cnt[l]++; }); const root = l => { while (parent[l] !== l) l = parent[l]; return l; };
    makeHooks({ mixed: true }).passage({ lab, W, H, c, cnt, root, parent, isOut: () => false, line, nameOf: new Map(names) }); return root(1) === root(2); };
  assert.equal(run(1.5), true); assert.equal(run(0.9), false); assert.equal(run(1.5, 1), false); assert.equal(run(1.5, 2, [[1, '事務室'], [2, '倉庫']]), false);
});
import { pickColor } from '../js/planview.js';
test('部屋の色：隣の部屋と同じ色にしない。番号は重ねない', () => {
  const B = x => [[[x, 0], [x + 1, 0], [x + 1, 1], [x, 1]]];
  const o = Array.from({ length: 8 }, (_, i) => ({ color: i, polys: B(i ? 100 + i * 5 : 1.1) })); const c = pickColor(B(0), o);
  assert.ok(!o.some(q => q.color === c)); assert.notEqual(c % 8, 0); assert.equal(pickColor(B(50), o), 8); assert.equal(pickColor(B(0), []), 0);
});
import { lampMarks } from '../js/reader2/lines.js';
test('照明の記号と配線は外す。丸の無い四角・太い四角・壁に突き当たる線は残す', () => {
  const ring = (x, y, r) => Array.from({ length: 24 }, (_, i) => { const a = i * Math.PI / 12, b = a + Math.PI / 12; return [x + r * Math.cos(a), y + r * Math.sin(a), x + r * Math.cos(b), y + r * Math.sin(b)]; });
  const box = (x, y, w, h) => [[x, y, x + w, y], [x + w, y, x + w, y + h], [x + w, y + h, x, y + h], [x, y + h, x, y]];
  const S = [...box(0, 0, 1.24, 0.22), ...ring(0.62, 0.11, 0.11), [1.24, 0.11, 2, 0.11], [2, 0.11, 2, 1], ...ring(2, 1.05, 0.05)];       // 照明 0〜3・丸 4〜27・配線 28,29・スイッチ
  const wall = S.length, T = [...S, [-1, -1, 5, -1], [0.3, 0, 0.3, -1], ...box(6, 0, 1.24, 0.22), ...box(9, 0, 0.6, 0.5), ...ring(9.3, 0.25, 0.2)], r = new Set(lampMarks(T));
  for (let i = 0; i < 30; i++) assert.ok(r.has(i), '外す ' + i); for (let i = wall; i < T.length; i++) assert.ok(!r.has(i), '残す ' + i);
  const o = [...ring(0, 0, 0.09), [-0.03, -0.08, -0.03, 0.08], [0.03, -0.08, 0.03, 0.08], ...ring(3, 0, 0.09)], q = new Set(lampMarks(o));   // コンセントは外す。中に線が無い丸（たて管）は残す
  for (let i = 0; i < o.length; i++) assert.equal(q.has(i), i < 26);
});
test('カウンターの下：図に「カウンター」と書いてある台だけ、部屋の床に入れる', () => {
  const run = t => { const c = 0.02, W = 200, H = 150, lab = new Int32Array(W * H).fill(-2), line = new Uint8Array(W * H).fill(1); for (let y = 5; y < 145; y++) for (let x = 5; x < 195; x++) if (y !== 20) lab[y * W + x] = y < 20 ? 2 : 1;
    const cnt = [0, 0, 0], parent = [0, 1, 2]; lab.forEach(l => { if (l > 0) cnt[l]++; }); const root = l => { while (parent[l] !== l) l = parent[l]; return l; };
    makeHooks({ mixed: true }).under({ lab, W, H, c, cnt, edge: [0, 660, 410], root, parent, isOut: () => false, line, texts: [{ t, x: 1.5, y: 0.5 }] }); return root(2) === 1; };
  assert.equal(run('カウンター'), true); assert.equal(run('倉庫'), false);
});
import { partitionLines, capLines, furniture } from '../js/reader2/lines.js';
test('間仕切りの拾い戻し：壁から壁へ渡る2本線だけ。机の2本線・片方が浮いた線・窓ぎわの棚は拾わない', () => {
  const wall = [[0, 0, 10, 0, 0], [0, 6, 10, 6, 0], [0, 0, 0, 6, 0], [10, 0, 10, 6, 0]];
  const ok = [[4, 0.02, 4, 3, 1], [4.06, 0.02, 4.06, 2.94, 1], [4.06, 2.94, 9.98, 2.94, 1], [4, 3, 9.98, 3, 1]];                 // 角で曲がって壁へ届く仕切り
  const ng = [[1, 2, 3, 2, 1], [1, 2.05, 3, 2.05, 1], [0.02, 4, 2, 4, 1], [0.02, 4.06, 2, 4.06, 1], [0.02, 5.85, 9.98, 5.85, 1], [0.02, 5.92, 9.98, 5.92, 1], [7, 0.02, 7, 2.9, 1]];
  const table = Array.from({ length: 9 }, (_, i) => [8 + i * 0.07, 0.02, 8 + i * 0.07, 5.98, 1]);       // 壁から壁まである木目
  assert.deepEqual(partitionLines([...wall, ...table], s => s[4] === 0, s => s[4] === 1), []);
  assert.deepEqual(partitionLines([...wall, ...ok, ...ng], s => s[4] === 0, s => s[4] === 1).sort((a, b) => a - b), [4, 5, 6, 7]);
});
test('壁の端をふさぐ短い線：残した線の端と端をつなぐ物だけ拾い戻す', () => {
  const S = [[0, 0, 0, 3, 0], [0.15, 0, 0.15, 3, 0], [-0.01, 3, 0.16, 3, 1], [0, 1.5, 0.15, 1.5, 1], [0.15, 3, 0.3, 3, 1], [2, 2, 2.2, 2, 1], [5, 0, 5, 1, 0], [5.05, 0, 5.05, 1, 0], [5, 1, 5.05, 1, 1]];
  assert.ok(furniture({ n: 15432, mean: 0.09 }) && !furniture({ n: 55, mean: 0.31 }));
  assert.deepEqual(capLines(S, s => s[4] === 0, s => s[4] === 1), [2]);
});
import { exclZones, cutOpenings, isExcl } from '../js/reader2/lines.js';
test('「工事対象外」の囲い：×印の中に字がある所だけ切り分ける。字だけ・×印だけ・注意書きでは切らない', () => {
  const wall = [[0, 0, 10, 0], [10, 0, 10, 8], [10, 8, 0, 8], [0, 8, 0, 0]], X = [[6, 0, 10, 5], [6, 5, 10, 0], [5.8, 0, 5.8, 5.2], [5.8, 5.2, 10, 5.2]], S = [...wall, ...X], k = (s, i) => i < 4;
  const z = exclZones(S, [{ t: '工事対象外', x: 7.5, y: 2 }], k); assert.equal(z.length, 1); assert.deepEqual(z[0].box, [5.8, 0, 10, 5.2]); assert.deepEqual(z[0].cut, [[5.8, 0, 5.8, 5.2], [5.8, 5.2, 10, 5.2]]);
  assert.equal(exclZones(S, [{ t: '工事対象外', x: 2, y: 6 }], k).length, 0); assert.equal(exclZones(S, [{ t: 'AC', x: 7.5, y: 2 }], k).length, 0);
  assert.ok(isExcl('ﾋﾞﾆﾙｶｰﾃﾝ内工事対象外')); assert.ok(!isExcl('※ﾋﾞﾆﾙｶｰﾃﾝ内部は工事対象外')); assert.ok(!isExcl('工事'));
  const open = cutOpenings([{ i: 1, poly: [[0, 0], [5.78, 0], [5.78, 5.22], [10, 5.22], [10, 8], [0, 8]] }], { 1: [{ ty: 'd', len: 0.8, a: [0, 1], b: [0, 1.8], n: [-1, 0] }, { ty: 'g', len: 5, a: [5.8, 0], b: [5.8, 5], n: [1, 0] }] }, z[0].cut)[1];
  assert.equal(open.length, 3); assert.ok(Math.abs(open.filter(r => r.ty === 'g').reduce((t, r) => t + r.len, 0) - 9.4) < 0.1); assert.deepEqual(open.find(r => r.cut && r.n[0]).n, [1, 0]);
});
import { coverOpenings } from '../js/reader2/lines.js';
test('間仕切りがある所は開口にしない：重なる分だけ取る。ドア・カーテンの所はそのまま', () => {
  const o = coverOpenings({ 1: [{ ty: 'g', len: 5, a: [3, 0], b: [3, 5], n: [1, 0] }, { ty: 'd', len: 0.8, a: [3, 1], b: [3, 1.8], n: [1, 0] }, { ty: 'g', cut: true, len: 2, a: [3, 0], b: [3, 2], n: [1, 0] }], 2: [{ ty: 'g', len: 1, a: [3.1, 1], b: [3.1, 2], n: [-1, 0] }] }, [[2.95, 0, 2.95, 3]]);
  assert.deepEqual(o[1].map(r => [r.ty, r.len]), [['g', 1.97], ['d', 0.8], ['g', 2]]); assert.equal(o[2], undefined);
});
import { stairPaths } from '../js/reader2/lines.js';
test('階段の進む線：踏み板を横切って矢印で終わる線だけ。寸法線（両端が矢印）・踏み板の無い矢印では拾わない', () => {
  const tread = Array.from({ length: 9 }, (_, i) => [0, i * 0.27, 1.2, i * 0.27]), arr = (x, y, d) => [[x, y, x - 0.05, y + 0.12 * d], [x, y, x + 0.05, y + 0.12 * d]];
  const path = [[0.6, -0.2, 0.6, 2.8], [0.6, 2.8, 2, 2.8], [2, 2.8, 2, 2.3]], zig = [[1.4, 2.4, 2.2, 2.25], [2.2, 2.25, 2.1, 2], [2.1, 2, 2.8, 1.8]];
  const S = [...tread, ...path, ...arr(2, 2.3, 1), ...zig], R = stairPaths(S);
  assert.equal(R.length, 1); assert.deepEqual([...R[0].hide].sort((a, b) => a - b), [9, 10, 11, 12, 13]);
  assert.equal(stairPaths([...tread, [0.6, -0.2, 0.6, 2.8], ...arr(0.6, 2.8, -1), ...arr(0.6, -0.2, 1)]).length, 0);
  assert.equal(stairPaths([...path, ...arr(2, 2.3, 1)]).length, 0);
});
test('階段の進む線が通る区画：名前の無い踊り場は対象外、名前がある物入・線がかすめただけの大きい部屋は触らない', () => {
  const box = (i, x, y, w, h, name = '') => ({ i, name, area: w * h, peri: 2 * (w + h), poly: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] });
  const A = analyzeAll({ faces: [box(1, 0, 2.3, 1.3, 1.2), box(2, 1.4, 2, 1.3, 1.5, '階段下物入'), box(3, -8, -6, 10, 6)], shapes: true, stairs: [[[0.6, -0.7, 0.6, 2.8], [0.6, 2.8, 2, 2.8], [2, 2.8, 2, 2.3]]] });
  assert.equal(A.marks[1].type, 'stair'); assert.equal(A.marks[2], undefined); assert.equal((A.marks[3] || {}).type === 'stair', false);
});
import { leaderLines } from '../js/reader2/lines.js';
test('注記の引き出し線：矢印で終わり、根元に字がある線だけ外す。寸法線・数字だけ・字の無い矢印・壁はそのまま', () => {
  const g = (a, k) => a.map(q => [...q, k]), arr = (x, y, d) => [[x, y, x - 0.04, y - 0.15 * d], [x, y, x + 0.04, y - 0.15 * d]];
  const wall = g([[0, 3, 3, 3], [0, 0, 0, 3]], 0), note = g([[1.2, 3, 1.2, 2.2], ...arr(1.2, 3, 1), [1.2, 2.2, 0, 2.2]], 1), S = [...wall, ...note], t = [{ t: 'ﾄｲﾚﾌﾞｰｽ', x: 0.1, y: 2.5 }];
  assert.deepEqual(leaderLines(S, t).sort((a, b) => a - b), [2, 3, 4, 5]);
  assert.equal(leaderLines(S, [{ t: '1,200', x: 0.1, y: 2.5 }]).length, 0); assert.equal(leaderLines(S, [{ t: '便所', x: 5, y: 9 }]).length, 0);
  const dim = g([[2, 0, 2, 3], ...arr(2, 3, 1), ...arr(2, 0, -1)], 1); assert.equal(leaderLines(dim, [{ t: '便所', x: 2.1, y: 1.5 }]).length, 0);
});
import { doorLeaves } from '../js/reader2/lines.js';
test('扉の無い開口：すぐ外（20cm まで）に線が端まである所は開口にしない。内側の線・遠い線では消さない', () => {
  const g = () => ({ 1: [{ ty: 'g', len: 1, a: [0, 0], b: [1, 0], n: [0, -1] }] });
  assert.equal(coverOpenings(g(), [[-1, -0.15, 2, -0.15]], true)[1], undefined);
  assert.equal(coverOpenings(g(), [[-1, 0.15, 2, 0.15]], true)[1].length, 1); assert.equal(coverOpenings(g(), [[-1, -0.25, 2, -0.25]], true)[1].length, 1);
  assert.equal(coverOpenings(g(), [[-1, -0.15, 0.4, -0.15]], true)[1][0].len, 0.57);
});
test('扉の板の線：軸から出て、円弧の端に届く線だけ', () => {
  const d = [{ c: [0, 0], m: [0.5657, 0.5657], r: 0.8 }], S = [[0, 0, 0.8, 0], [0, 0.8, 0, 0], [0, 0, 0.5, 0], [1, 1, 1.8, 1]];
  assert.deepEqual(doorLeaves(S, d), [[0, 0, 0.8, 0], [0, 0.8, 0, 0]]);
});
import { glassDoors, glassOpenings } from '../js/reader2/lines.js';
test('ガラスの自動ドア：割り付けが左右対称で、真ん中に印がある所だけ。面した部屋の辺は端から端まで開口', () => {
  const F = [[0, 0, 4, 0], [0, 0.06, 4, 0.06], [0, 0.03, 1, 0.03], [1, 0.045, 3, 0.045], [3, 0.03, 4, 0.03]], tick = [2, -0.2, 2, 0.26];
  assert.equal(glassDoors(F).length, 0); assert.equal(glassDoors([F[0], F[1], tick]).length, 0);
  const G = glassDoors([...F, tick]); assert.equal(G.length, 1); assert.equal(glassDoors([...F, tick], () => true, [[1, 0.1]]).length, 0); assert.equal(glassDoors([...F, tick], () => true, [[1, 1]]).length, 1); assert.deepEqual(G[0].tick, [5]);
  const faces = [{ i: 1, poly: [[0, 0.1], [3, 0.1], [3, 0.2], [4, 0.2], [4, 3], [0, 3]] }, { i: 2, poly: [[0, -3], [4, -3], [4, -0.04], [0, -0.04]] }, { i: 3, poly: [[0, 5], [4, 5], [4, 8], [0, 8]] }];
  const o = glassOpenings(faces, { 1: [{ ty: 'g', len: 1, a: [3, 0.2], b: [4, 0.2], n: [0, -1] }, { ty: 'd', len: 0.8, a: [4, 1], b: [4, 1.8], n: [1, 0] }] }, G);
  assert.deepEqual(o[1].map(r => [r.ty, r.len]), [['d', 0.8], ['g', 4]]); assert.deepEqual(o[2].map(r => [r.len, r.n]), [[4, [0, 1]]]); assert.equal(o[3], undefined);
});
import { doorTicks, tickDoors } from '../js/reader2/lines.js';
test('扉の真ん中の印：枠の長さを扉の幅にする（引き戸・親子扉）。両側に部屋がある所だけ', () => {
  const S = [[1, 0, 2.2, 0], [1, 0.03, 2.2, 0.03], [1.4, -0.2, 1.4, 0.25]], T = doorTicks(S); assert.equal(T.length, 1); assert.deepEqual([T[0].i, T[0].v, T[0].a, T[0].b], [2, 0, 1, 2.2]);
  assert.equal(doorTicks([...S, [1.4, 0.25, 3, 0.25]]).length, 0); assert.equal(doorTicks([S[0], S[2]]).length, 0);
  const up = { i: 1, poly: [[0, 0.2], [4, 0.2], [4, 3], [0, 3]] }, dn = { i: 2, poly: [[0, -3], [4, -3], [4, -0.1], [0, -0.1]] };
  const o = tickDoors([up, dn], { 1: [{ ty: 'd', len: 0.8, a: [1.4, 0.2], b: [2.2, 0.2], n: [0, -1] }, { ty: 'g', len: 0.4, a: [1, 0.2], b: [1.4, 0.2], n: [0, -1] }] }, T);
  assert.deepEqual(o[1].map(r => [r.ty, r.len]), [['d', 1.2]]); assert.deepEqual(o[2].map(r => [r.ty, r.len, r.n]), [['d', 1.2, [0, 1]]]);
  assert.deepEqual(tickDoors([up], { 1: [{ ty: 'g', len: 1.2, a: [1, 0.2], b: [2.2, 0.2], n: [0, -1] }] }, T), {});
});
test('要らない見えない線：同じ部屋の途中のすき間と、柱の間のへこみを床に戻す。窓・扉の枠の手前は戻さない', () => {
  const run = far => { const W = 104, H = 170, lab = new Int32Array(W * H).fill(-2), line = new Uint8Array(W * H).fill(1), cnt = new Int32Array(6);
    const box = (l, y0, y1) => { for (let y = y0; y < y1; y++) for (let x = 2; x < 102; x++) { lab[y * W + x] = l; line[y * W + x] = 0; cnt[l]++; } }, seam = y => { for (let x = 2; x < 102; x++) line[y * W + x] = 2; };
    box(1, 1, 61); seam(61); box(2, 62, 72); seam(72); box(3, 73, 133); seam(133); box(4, 134, 146); box(5, 147, 147 + far);
    const parent = [0, 1, 2, 1, 4, 5], root = l => { while (parent[l] !== l) l = parent[l]; return l; };
    makeHooks({}).seam({ lab, W, H, c: 0.02, cnt, root, parent, isOut: l => l === 5, line }); return [root(2), root(4), lab[61 * W + 50], lab[133 * W + 50]]; };
  const a = run(10); assert.equal(a[0], 1); assert.equal(a[1], 1); assert.ok(a[2] > 0 && a[3] > 0); assert.equal(run(1)[1], 4);
});
test('扉：向こう側の「扉の無い開口」はドアにそろえる。離れた所・同じ向きはそのまま', () => {
  const g = (y, n) => ({ ty: 'g', len: 0.9, a: [0, y], b: [0.9, y], n: [0, n] }), d = { ty: 'd', len: 0.8, a: [0.05, 0], b: [0.85, 0], n: [0, 1] };
  const o = tickDoors([], { 1: [{ ...d }], 2: [g(0.3, -1)], 3: [g(0.8, -1)], 4: [g(0.3, 1)] }, []); assert.deepEqual([o[2][0].ty, o[3][0].ty, o[4][0].ty], ['d', 'g', 'g']);
});
test('器具：囲みの線を外すと出てくる便器だけ、1つずつ差し替える', () => {
  const L = (a, b, ly = 'A') => ({ k: 'line', ly, a, b }), at = (x, w = 880, h = 1400, ly = 'A') => [L([x, 0], [x + w, 0], ly), L([x + w, 0], [x + w, h], ly), L([x + w, h], [x, h], ly), L([x, h], [x, 0], ly)];
  const wc = [L([200, 100], [600, 100]), L([600, 100], [600, 500])], T = x => ({ t: 'toilet', b: [x + 0.2, 0.1, x + 0.6, 0.8], ly: 'A' }), tub = { t: 'bath', b: [0, 0, 0.88, 1.4], ly: 'A' }, real = { t: 'bath', b: [9, 0, 9.8, 1.5], ly: 'A' };
  const first = { g: 'もとの線', fx: [tub, real] }, seen = [], toilet = E => { seen.push(E.length); return { g: 'x', fx: [T(0)] }; }, ts = r => r.fx.map(x => x.t).join();
  const r = rebuildBooths([...at(0), ...wc, L([0, 0], [880, 0], 'B')], [], first, toilet);
  assert.equal(ts(r), 'bath,toilet'); assert.equal(r.fx[0].b[0], 9); assert.equal(r.g, 'もとの線'); assert.ok(seen[0] >= 2 && seen[0] <= 3);     // 離れた所の本物の浴槽は、見分け直しで出てこなくても残す
  assert.equal(new Set(r.fx.map(x => x.id)).size, 2);
  /* 浴槽とも出ずに消えていた、幅の広いブース（線・閉じた形のどちらでも） */
  const none = { fx: [] }, T2 = () => ({ fx: [T(0.2)] });
  assert.equal(ts(rebuildBooths([...at(0, 1200, 1600), ...wc], [], none, T2)), 'toilet');
  assert.equal(ts(rebuildBooths([{ k: 'poly', closed: true, ly: 'A', pts: [[0, 0], [1200, 0], [1200, 1600], [0, 1600]] }, ...wc], [], none, T2)), 'toilet');
  /* 四角い流しの槽（角が全部埋まる）は、便器と出ても使わない */
  const sq = [[400, 100], [800, 100], [800, 800], [400, 800]]; assert.equal(rebuildBooths([...at(0, 1200, 1600), { k: 'poly', closed: true, ly: 'A', pts: sq }], [], none, T2), none);
  /* 浴槽と見られた囲みの中の小さい SK は差し替える。浴槽とほぼ同じ大きさの物（本物の浴槽の内側）は差し替えない */
  assert.equal(ts(rebuildBooths([...at(0), ...wc], [], first, () => ({ fx: [{ t: 'sink', b: [0.2, 0.4, 0.7, 0.9], ly: 'A' }] }))), 'bath,sink');
  assert.equal(rebuildBooths([...at(0), ...wc], [], first, () => ({ fx: [{ t: 'counter', b: [0.05, 0.05, 0.83, 1.35], ly: 'A' }] })), first);
  /* 何も無かった所に洗面台が出てきただけでは足さない（机や棚のことが多い） */
  assert.equal(rebuildBooths([...at(0), ...wc], [], none, () => ({ fx: [{ t: 'counter', b: [0.1, 0.1, 0.7, 1.3], ly: 'A' }] })), none);
  /* 囲みの外の便器・囲みが無い図面は、そのまま */
  assert.equal(rebuildBooths([...at(0), ...wc], [], first, () => ({ fx: [{ ...T(5) }] })), first);
  assert.equal(rebuildBooths(wc, [], none, () => assert.fail()), none);
});
