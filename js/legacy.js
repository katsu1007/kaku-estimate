/* 器具とドア・開口の読み取り。
 * 前のKAKU（old/）の読み取りの部分を、画面に出さずに裏で動かして結果だけもらう。
 * 読み取りの精度を変えないため、前のKAKUのコードには手を入れない（テスト図面22枚と実図面で同じ結果になることを確かめてある）。
 * 前のKAKUの保存場所には、作業用の案件と図面を残さない（読み終わったら消す）。 */

import { patchSource, patchOuter, makeHooks } from './reader2/patch.js';
import { crossMarks, lampMarks, partitionLines, capLines, exclZones, cutOpenings, coverOpenings, stairPaths, leaderLines, doorLeaves, glassDoors, glassOpenings, doorTicks, tickDoors } from './reader2/lines.js';
import { facePoly } from './reader2/outline.js';
import { findFixtures, rebuildBooths } from './reader2/fixtures.js';

/* 線で囲んだ便所のブースを「浴槽」と数えた時だけ、囲みの線を外して見分け直す（裏で動かす読み取りの中だけ。前のKAKUのファイルは変えない） */
function wrapBuild(W) {
  try {
    W.__kxBuild0 = W.eval('KF_build');
    W.__kxBuild = (ents, P, fac, roles) => { const first = W.__kxBuild0(ents, P, fac, roles); try { return rebuildBooths(ents, P && P.faces, first, e => W.__kxBuild0(e, P, fac, roles)); } catch (e) { console.warn('器具の見分け直しに失敗', e); return first; } };
    W.eval('KF_build=window.__kxBuild');
  } catch (e) { console.warn('器具の見分け直しを用意できませんでした', e); }
}

let readerPromise = null;
export function getReader() {
  if (readerPromise) return readerPromise;
  readerPromise = new Promise((resolve, reject) => {
    const f = document.createElement('iframe');
    f.title = '器具の読み取り'; f.setAttribute('aria-hidden', 'true');
    f.style.cssText = 'position:absolute;left:-9999px;top:0;width:1200px;height:800px;border:0;visibility:hidden';
    f.src = './old/index.html?reader=1';
    document.body.appendChild(f);
    let n = 0;
    const t = setInterval(() => {
      try {
        const W = f.contentWindow;
        const ef = W && W.document && W.document.getElementById('engineFrame');
        /* 部品が最後まで開いてから使う（遅い端末では、途中で始めると後ろの方の部品がまだ無い） */
        if (ef && ef.contentWindow && ef.contentWindow.KakuEngine && typeof W.runDrawingImport === 'function' && W.document.readyState !== 'loading' && W.eval('typeof KF_build') === 'function') { clearInterval(t); wrapBuild(W); resolve(W); return; }
      } catch (e) { clearInterval(t); readerPromise = null; reject(new Error('器具の読み取りの部品を開けませんでした：' + e.message)); return; }
      if (++n > 300) { clearInterval(t); readerPromise = null; reject(new Error('器具の読み取りの部品が起動しませんでした')); }
    }, 100);
  });
  return readerPromise;
}

const wait = (fn, ms) => new Promise(res => { const t0 = Date.now(); const t = setInterval(() => { let v; try { v = fn(); } catch (e) { v = null; } if (v || Date.now() - t0 > ms) { clearInterval(t); res(v); } }, 100); });

/* JWW・DXF を読んで、図面（区画）・器具・ドア・開口を返す。
 * 前のKAKUの変数（KAKU_plan・current・data など）は let で宣言されていて window から見えないので、
 * 前のKAKUの中で式を評価して読み書きする（W.eval） */
export async function readWithFixtures(file, opt = {}) {
  const W = await getReader();
  const G = code => W.eval(code);
  const before = G('data.map(p=>p.id)');
  G('newProject()');
  const tmpId = G('current&&current.id');
  try {
    const tab = W.document.querySelector('.tab[data-tab=drawing]'); if (tab) tab.click();
    const dt = new W.DataTransfer();
    dt.items.add(new W.File([await file.arrayBuffer()], file.name, { type: file.type || 'application/octet-stream' }));
    W.document.getElementById('file').files = dt.files;
    G('KAKU_plan=null;KAKU_fix=null;runDrawingImport()');
    const ok = await wait(() => G('KAKU_plan'), 90000);
    if (!ok) throw new Error('図面を読めませんでした（時間切れ）');
    await wait(() => G('KAKU_fix'), 8000);
    const R = G(`(()=>{const P=KAKU_plan,F=KAKU_fix,q=v=>Math.round(v*1000)/1000;
      const plan={segs:P.segs.map(s=>s.map(q)),dsegs:(P.dsegs||[]).map(s=>s.map(q)),gsegs:(P.gsegs||[]).map(s=>s.map(q)),
        faces:P.faces.map(f=>({i:f.i,name:f.name||'',area:f.area,peri:f.peri,ch:f.ch||0,poly:f.poly.map(p=>[q(p[0]),q(p[1])])})),titles:(P.titles||[]).slice(0,40)};
      let fixtures=[],open={};
      if(F&&F.fx){fixtures=F.fx.map(x=>{let o=null;try{o=KF_OUT[x.t]?KF_outPt(x):null}catch(e){}return{t:x.t,b:KF_gbox(x.b).map(q),back:KF_gback(x.back)||'',out:o?o.map(q):null}});
        const O=(typeof KX_openScan==='function'&&KX_openScan())||{};
        Object.keys(O).forEach(k=>{open[k]=O[k].map(r=>({ty:r.ty,len:Math.round(r.len*100)/100,a:r.a.map(q),b:r.b.map(q),n:r.n.map(q)}))})}
      return JSON.stringify({plan,fixtures,open,doors:F&&F.doors?F.doors.length:0,doorList:(F&&F.doors||[]).filter(d=>d&&d.c).map(d=>({c:d.c.map(q),m:(d.m||d.c).map(q),r:+d.r||0.8})),fixG:F&&F.g||'',fixGd:F&&F.gd||''})})()`);
    const out = JSON.parse(R);
    /* 図面の文字（新しい読み取り js/reader2 が使う）。読み取りの部品の中身を「読むだけ」で、今の読み取りの結果は変えない。取れなくても読み込みは続ける */
    try {
      const E = W.document.getElementById('engineFrame').contentWindow;
      out.texts = JSON.parse(E.eval(`JSON.stringify((RG.texts||[]).map(t=>{const M=rgM(),p=KAKU_rerot([t.x*M,t.y*M],M);return{t:String(t.t||'').trim(),x:Math.round(p[0]*1000)/1000,y:Math.round(p[1]*1000)/1000}}).filter(t=>t.t).slice(0,4000))`));
    } catch (e) { out.texts = []; }
    /* 図面の長い縦・横の線（1m以上。図枠を探すのに使う）。画面に出す線（plan.segs）は数が多い図面では間引いてあるので、間引く前の線から取る */
    try {
      const E = W.document.getElementById('engineFrame').contentWindow;
      out.longSegs = JSON.parse(E.eval(`(()=>{const M=rgM(),o=[];RG.segs.forEach(s=>{const a=KAKU_rerot([s[1]*M,s[2]*M],M),b=KAKU_rerot([s[3]*M,s[4]*M],M),dx=Math.abs(b[0]-a[0]),dy=Math.abs(b[1]-a[1]);if(Math.max(dx,dy)<1||Math.min(dx,dy)>0.01)return;o.push([a[0],a[1],b[0],b[1]].map(v=>Math.round(v*1000)/1000))});return JSON.stringify(o.slice(0,60000))})()`));
    } catch (e) { out.longSegs = []; }
    /* 新しい読み取り・段階3：線のまとまりの「使う・使わない」を選び直して、同じ区画探しをもう一度回す。
     * opt.regroup(out, raw) が「使わないにするまとまりの番号」を返した時だけ回す。回した後は元の選び方に戻して探し直すので、今の読み取りの結果は変わらない。
     * 開口（ドア・扉の無い開口）は、前のKAKUの調べ方に、探し直した区画を一時的に渡して出す */
    if (opt.regroup) {
      try {
        const E = W.document.getElementById('engineFrame').contentWindow;
        const raw = JSON.parse(E.eval(`(()=>{const M=rgM(),ix=new Map(RG.groups.map((g,i)=>[g.key,i])),q=v=>Math.round(v*1000)/1000;
          return JSON.stringify({groups:RG.groups.map(g=>({layer:g.layer,on:!!g.on})),segs:RG.segs.map(s=>{const a=KAKU_rerot([s[1]*M,s[2]*M],M),b=KAKU_rerot([s[3]*M,s[4]*M],M),i=ix.get(gkey(s));return [q(a[0]),q(a[1]),q(b[0]),q(b[1]),i==null?-1:i]})})})()`));
        let off = (opt.regroup(out, raw) || []).filter(i => raw.groups[i] && raw.groups[i].on);
        /* 壁のまとまりだけを残した図面：外した線の中の、間仕切り壁と壁の端をふさぐ線だけを拾い戻す（そのまとまりは「使う」に戻して、ほかの線を1本ずつ外す） */
        let back = [], hide = [];
        if (out.wallLayers && off.length) {
          const gone0 = new Set(off), other = new Set(out.wallOther || []);
          const kept = s => s[4] >= 0 && raw.groups[s[4]].on && !gone0.has(s[4]), from = s => other.has(s[4]);
          back = partitionLines(raw.segs, kept, from); { const b0 = new Set(back); if (back.length) back.push(...capLines(raw.segs, (s, i) => kept(s) || b0.has(i), from)); }
          if (back.length) { const bs = new Set(back), bg = new Set(back.map(i => raw.segs[i][4])); off = off.filter(i => !bg.has(i)); raw.segs.forEach((s, i) => { if (bg.has(s[4]) && !bs.has(i)) hide.push(i); }); }
        }
        {
          /* 外すまとまりが無い時は、区画は探し直さずに、形（角が斜めに切れる所）だけ作り直す */
          E.__kxOff = off; E.__kxPoly = facePoly;
          /* 探し直す時だけ：×印の線・照明の記号と配線を外し（ハッチと同じ扱い）、部品の関数を、決まりを足した写しに一時的に替える（patch.js。部品のファイルは変えない） */
          const stairs = off.length ? stairPaths(raw.segs) : [];     // 階段の進む線（踊り場を2つに切るので外し、階段の印に使う）
          let hinge = []; try { hinge = JSON.parse(G('JSON.stringify((KAKU_fix.doors||[]).filter(d=>d.c).map(d=>KF_G(d.c)))')); } catch (e) { console.warn('扉の軸を読めませんでした', e); }
          const glass = off.length ? glassDoors(raw.segs, s => s[4] >= 0 && raw.groups[s[4]].on, hinge) : [];     // ガラスの自動ドア（真ん中の印の線は床に切り込みを作るので外す）
          const ticks = off.length && out.wallLayers ? doorTicks(raw.segs, s => s[4] >= 0 && raw.groups[s[4]].on) : [];     // 扉・窓の真ん中の印の線（壁の線だけに絞れた図面だけ）
          E.__kxX = off.length ? [...glass.flatMap(g => g.tick), ...ticks.filter(t => !t.wide).map(t => t.i), ...crossMarks(raw.segs), ...lampMarks(raw.segs), ...stairs.flatMap(q => q.hide), ...leaderLines(raw.segs, out.texts || []), ...hide] : [];
          /* 流し・洗面台・SK の場所：器具を形で見分け直す図面ではその結果、それ以外は今の読み取りの器具。傾いた図面は座標が違うので使わない */
          let ents = null, wet = out.fixtures || [];
          if (out.wallLayers) {
            try {
              const buf = await file.arrayBuffer(); let D;
              if (/\.dxf$/i.test(file.name)) { let t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { t = new TextDecoder('shift_jis').decode(buf); } D = G('KE_parseDXF')(t); }
              else D = await G('KE_parseJWW')(buf, { blocks: true });
              G('KE_scaleUnits')(D); ents = D.ents; wet = findFixtures({ ents, layers: out.wallLayers });
            } catch (e) { console.warn('器具の見分け直しに失敗', e); }
          }
          const flat = E.eval('(()=>{const M=rgM(),a=KAKU_rerot([3,7],M);return Math.abs(a[0]-3)+Math.abs(a[1]-7)<0.001})()');
          /* 「工事対象外」と書いてある囲いを、部屋から切り分ける */
          const goneZ = new Set(off), hideZ = new Set(hide), zones = flat && off.length ? exclZones(raw.segs, out.texts || [], (s, i) => s[4] >= 0 && raw.groups[s[4]].on && !goneZ.has(s[4]) && !hideZ.has(i)) : [];
          E.__kxH = makeHooks({ add: zones.flatMap(z => z.cut), mixed: !out.wallLayers, wet: flat ? wet.filter(x => x && x.b && ['sink', 'slop', 'counter', 'kitchen', 'trough', 'urinal'].includes(x.t)).map(x => ({ t: x.t, b: x.b })) : [] }); const pat = patchSource(E.eval('rgCompute0.toString()')); E.__kxSrc = pat.src; const pat2 = patchOuter(E.eval('rgCompute.toString()')); E.__kxSrc2 = pat2.src; pat.missing.push(...pat2.missing);
          if (pat.missing.length) console.warn('読み取りの部品に差し込めない決まりがあります', pat.missing);
          E.eval(`(()=>{const keep=RG.groups.map(g=>g.on),fp=window.rgFacePoly,re=window.__kxOff.length>0,hk=RG.hatch,c0=rgCompute0,c1=rgCompute;try{if(re){RG.hatch=new Set([...(hk||[]),...window.__kxX]);
            rgCompute0=(0,eval)('('+window.__kxSrc+')');rgCompute=(0,eval)('('+window.__kxSrc2+')');
            window.__kxOff.forEach(i=>{RG.groups[i].on=false});rgCompute()}
            window.rgFacePoly=f=>window.__kxPoly(RG&&RG.grid,f)||fp(f);window.__kxP2=KakuEngine.plan();
            /* 開口（壁の線が無い所）を探すための線：plan() の線は 9,000 本を超えると間引かれて、壁の無い所が増えて見えるので、間引く前の線に替える */
            if(window.__kxP2){const M=rgM(),on=new Set(RG.groups.filter(g=>g.on).map(g=>g.key)),S=[];RG.segs.forEach((s,i)=>{if(!on.has(gkey(s))||(RG.autoHatch&&RG.hatch&&RG.hatch.has(i)))return;const a=KAKU_rerot([s[1]*M,s[2]*M],M),b=KAKU_rerot([s[3]*M,s[4]*M],M);S.push([a[0],a[1],b[0],b[1]])});window.__kxP2.segs=S}}finally{window.rgFacePoly=fp;rgCompute0=c0;rgCompute=c1;RG.hatch=hk;if(re){RG.groups.forEach((g,i)=>{g.on=keep[i]});rgCompute()}}})()`);
          const P2 = E.__kxP2; E.__kxP2 = null;
          if (P2 && P2.faces && P2.faces.length) {
            W.__kxP2 = P2;
            const wallL = P2.segs;
            try { const DR = JSON.parse(G(`JSON.stringify((KAKU_fix.doors||[]).filter(d=>d.c&&d.m).map(d=>({c:KF_G(d.c),m:KF_G(d.m),r:+d.r||.8})))`)); P2.segs = wallL.concat(doorLeaves(raw.segs, DR)); } catch (e) { console.warn('扉の板の線を足せませんでした', e); }
            const R2 = JSON.parse(G(`(()=>{const keep=KAKU_plan,P=window.__kxP2,q=v=>Math.round(v*1000)/1000,open={};let O={};
              try{KAKU_plan=P;O=(typeof KX_openScan==='function'&&KX_openScan())||{}}finally{KAKU_plan=keep}
              Object.keys(O).forEach(k=>{open[k]=O[k].map(r=>({ty:r.ty,len:Math.round(r.len*100)/100,a:r.a.map(q),b:r.b.map(q),n:r.n.map(q)}))});
              return JSON.stringify({open,faces:P.faces.map(f=>({i:f.i,name:f.name||'',area:f.area,peri:f.peri,ch:f.ch||0,poly:f.poly.map(p=>[q(p[0]),q(p[1])])}))})})()`));
            W.__kxP2 = null;
            if (back.length && flat) coverOpenings(R2.open, back.map(i => raw.segs[i]));
            coverOpenings(R2.open, wallL, true);
            if (glass.length) glassOpenings(R2.faces, R2.open, glass);
            if (out.wallLayers && flat) tickDoors(R2.faces, R2.open, ticks);
            out.v2 = { faces: R2.faces, open: zones.length ? cutOpenings(R2.faces, R2.open, zones.flatMap(z => z.cut)) : R2.open, off, zones: zones.map(z => z.box), stairs: flat ? stairs.map(q => q.path) : [] };
            /* 壁のまとまりだけを使うと決めた図面（opt.regroup が out.wallLayers を入れた時）は、器具も形で見分け直す */
            if (ents) {
              try {
                const gone = new Set(off), hid = new Set(hide), walls = raw.segs.filter((s, i) => s[4] >= 0 && raw.groups[s[4]].on && !gone.has(s[4]) && !hid.has(i));
                const fx = findFixtures({ ents, layers: out.wallLayers, faces: out.v2.faces, walls });
                if (fx.length) out.v2.fixtures = fx;
              } catch (e) { console.warn('器具の見分け直しに失敗', e); }
            }
          }
        }
      } catch (e) { console.warn('区画の探し直しに失敗', e); }
    }
    return out;
  } finally {
    /* 作業用の案件と、その図面の保存を消す（前のKAKUの案件一覧に残さない） */
    try {
      if (tmpId != null && !before.includes(tmpId)) {
        W.__kxTmp = tmpId;
        G(`data=data.filter(p=>p.id!==window.__kxTmp);if(!data.length)data=[blank()];current=null;save();
          localStorage.removeItem('kaku-plan-'+window.__kxTmp);localStorage.removeItem('kaku-fix-'+window.__kxTmp)`);
      }
    } catch (e) { console.warn('作業用の案件を消せませんでした', e); }
  }
}

/* 前のKAKUに渡す時の種類：前のKAKUに無い種類（ステンレス流し）は、形が同じ洗面カウンターとして渡す */
export const oldType = t => t === 'trough' ? 'counter' : t;
export const FIX_NAMES = { toilet: '便器', urinal: '小便器', counter: '洗面台', sink: '手洗器・流し', slop: 'SK（掃除流し）', trough: 'ステンレス流し（長い手洗い）', bath: '浴槽', kitchen: 'キッチン', unknown: '判定保留', other: '器具ではない' };
/* 器具の種類ごとの、明細に入れる品目の初め（本体・取付手間）。画面で変えられる */
export const FIX_ITEMS = {
  toilet: ['s-b-wc1', 's-l-wc-on'], urinal: ['s-b-ur', 's-l-ur-on'], counter: ['s-b-wb600', 's-l-wb-on'], sink: ['s-b-hw', 's-l-hw-on'],
  slop: ['s-b-sk', 's-l-sk-on'], trough: ['s-b-sst', 's-l-sst-on'], bath: ['fx-ub', 's-l-ub-on'], kitchen: ['fx-kitchen', 's-l-ki-on']
};
export const FIX_WORDS = { toilet: ['便器', 'トイレ'], urinal: ['小便器'], counter: ['洗面'], sink: ['手洗', '流し'], slop: ['SK', '掃除流し'], trough: ['ステンレス流し'], bath: ['ユニットバス', '浴'], kitchen: ['キッチン'] };

/* 部屋（区画の組み合わせ）の、壁から引く開口。前のKAKUと同じ決め方：
 * 部屋の中の境目（となりの区画も同じ部屋）は数えない。ドアは幅×高さ（2.0m、天井が低い時は天井高−5cm）、扉の無い開口は幅×天井高 */
export function roomOpenRuns(faceIds, plan, open) {
  const pip = (x, y, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  const out = [];
  faceIds.forEach(i => (open[i] || []).forEach(run => {
    const mx = (run.a[0] + run.b[0]) / 2, my = (run.a[1] + run.b[1]) / 2;
    const inner = [0.1, 0.2, 0.35].some(o => { const x = mx + run.n[0] * o, y = my + run.n[1] * o; return faceIds.some(j => { if (j === i) return false; const f = plan.faces.find(z => z.i === j); return f && pip(x, y, f.poly); }); });
    if (!inner) out.push({ ty: run.ty, len: run.len });
  }));
  return out;
}

/* 照明の自動配置：前のKAKUの並べ方（壁から60cm＋均等割り、細い所は器具の先との真ん中に一列、列そろえ、欠き込み・斜めの壁の手直し）を
 * そのまま使う。前のKAKUで何度も確かめてきた並び方を、作り直してずらさないため。
 * faces: [{i, poly}]、fixtures: 図面の器具（細い通路の真ん中を決めるのに使う）
 * pitchOf(face, pitch): 照度が足りない時に間隔を詰めるかどうかを決める（need を返す）。戻り値は面ごとの点 */
export async function oldFaceLights(faces, fixtures, { base = 2, need = () => 0 } = {}) {
  const W = await getReader();
  W.__kxFx = (fixtures || []).filter(x => x && x.b).map(x => ({ t: oldType(x.t), b: x.b.slice() }));
  const keep = W.eval('KAKU_fix');
  W.eval('KAKU_fix={fx:window.__kxFx}');
  try {
    return faces.map(f => {
      const area = Math.abs(f.poly.reduce((s, a, k) => { const b = f.poly[(k + 1) % f.poly.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0)) / 2;
      const F = { i: f.i, poly: f.poly, area };
      const n0 = need(f);
      let pp = base, pts = W.KF_faceLights(F, pp) || [];
      while (pts.length < n0 && pp > 0.9 + 1e-6) { pp = Math.max(0.9, pp * 0.92); pts = W.KF_faceLights(F, pp) || []; }
      return { i: f.i, pitch: pp, need: n0, pts: pts.map(q => [Math.round(q[0] * 1000) / 1000, Math.round(q[1] * 1000) / 1000]) };
    });
  } finally { W.__kxTmpFix = keep; W.eval('KAKU_fix=window.__kxTmpFix'); }
}
