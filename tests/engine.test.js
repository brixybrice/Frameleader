// node tests/engine.test.js
const assert = require('assert');
const E = require('../engine.js');
let n = 0;
const t = (name, fn) => { fn(); n++; console.log('ok -', name); };
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} vs ${b}`);

t('parseRatio', () => {
  near(E.parseRatio('16:9'), 16 / 9, 1e-9, '16:9');
  near(E.parseRatio('2.39:1'), 2.39, 1e-9, '2.39:1');
  near(E.parseRatio('1,85'), 1.85, 1e-9, '1,85');
  near(E.parseRatio(2), 2, 0, '2');
});

t('Alexa 35 4.6K 16:9, 2.00, 95% (workflow doc)', () => {
  const r = E.computeFrame({ px: [4608, 2592], mm: [27.99, 15.75], squeeze: 1, ratio: 2, safety: 95 });
  assert.deepStrictEqual([r.frame.w, r.frame.h], [4608, 2304]);
  near(r.extraction.w, 4377, 1, 'w'); // doc: 4377
  assert.strictEqual(r.extraction.h, 2189);
  near(r.extraction.pctSource, 80.20, 0.05, '% from source');
});

t('Alexa 35 4.6K OG, 2.00, 95% (frameleader 4377x2189)', () => {
  const r = E.computeFrame({ px: [4608, 3164], mm: [27.99, 19.22], ratio: '2:1', safety: 0.95 });
  near(r.extraction.w, 4377, 1, 'w');
  assert.strictEqual(r.extraction.h, 2189);
  near(r.source.mmDiag, 33.95, 0.01, 'OG diag');
});

t('Alexa Mini OG 3.4K, 2.00, 95% (3253x1627, 70.18%)', () => {
  const r = E.computeFrame({ px: [3424, 2202], mm: [28.25, 18.17], ratio: 2, safety: 95 });
  assert.deepStrictEqual([r.extraction.w, r.extraction.h], [3253, 1627]);
  near(r.extraction.pctSource, 70.18, 0.05, '% from source');
  near(r.source.mmDiag, 33.59, 0.01, 'diag');
});

t('Anamorphic 2x on Mini 4:3 2.8K, 2.39', () => {
  const r = E.computeFrame({ px: [2880, 2160], mm: [23.76, 17.82], squeeze: 2, ratio: 2.39, safety: 100 });
  // desqueezed 5760x2160 → 2.67 > 2.39 → height-limited: 2160 high, 5162.4 desq → 2581 native
  assert.strictEqual(r.frame.h, 2160);
  near(r.frame.w, 2581, 1, 'native width');
  near(r.frame.ratioReal, 2.39, 0.002, 'desq ratio');
});

t('Output fit: 4.6K 16:9 into 1920x1080', () => {
  const fr = E.computeFrame({ px: [4608, 2592], mm: [27.99, 15.75], ratio: 2, safety: 95 });
  const o = E.computeOutput(fr, { px: [1920, 1080], mode: 'fit' });
  assert.deepStrictEqual([o.image.w, o.image.h], [1920, 1080]);
  assert.deepStrictEqual([o.extraction.w, o.extraction.h], [1824, 912]);
  assert.strictEqual(o.blanking.top, 84);
});

t('Output fit: OG into 1920x1080 → pillarbox', () => {
  const fr = E.computeFrame({ px: [4608, 3164], mm: [27.99, 19.22], ratio: 2, safety: 95 });
  const o = E.computeOutput(fr, { px: [1920, 1080], mode: 'fit' });
  assert.strictEqual(o.image.h, 1080);
  assert.ok(o.bars.left > 0 && o.bars.top === 0);
});

t('Output hadj: extraction width = output width (dailies 2.00 in 1920x1080)', () => {
  const fr = E.computeFrame({ px: [4608, 2592], mm: [27.99, 15.75], ratio: 2, safety: 95 });
  const o = E.computeOutput(fr, { px: [1920, 1080], mode: 'hadj' });
  assert.strictEqual(o.extraction.x, 0);
  assert.strictEqual(o.extraction.w, 1920);
  assert.strictEqual(o.extraction.h, 960);
  assert.strictEqual(o.blanking.top, 60);
  assert.ok(o.image.h > 1080); // camera image cropped top/bottom
});

t('ARRI XML v2.2 — A35 OG 1.66 @95% matches FLT fractions', () => {
  const fr = E.computeFrame({ px: [4608, 3164], mm: [27.99, 19.22], ratio: 1.66, safety: 95 });
  // FLT gives 4378 x 2638, offsets 115 / 263
  assert.strictEqual(fr.extraction.w, 4378);
  near(fr.extraction.h, 2638, 1, 'h');
  const x = E.arriXML(fr, { model: 'Alexa 35', modeName: '4.6K 3:2 Open Gate' });
  assert.ok(x.includes("<framelines version='2.2'>"));
  assert.ok(x.includes('<left>0.024956597222222224</left>')); // 115/4608, identical to FLT
  assert.ok(x.includes('<framelineScaling framelineRect="formatA">95.000000000000000</framelineScaling>'));
  assert.ok(x.includes('<aspect>1.46</aspect>'));
  const top = +x.match(/<top>([\d.]+)<\/top>/)[1];
  assert.ok(top === 263 / 3164 || top === 264 / 3164, 'top fraction');
});

t('ARRI XML legacy — Mini LF UHD 1.66 @100% (FLT example)', () => {
  const fr = E.computeFrame({ px: [3840, 2160], mm: [31.68, 17.82], ratio: 1.66, safety: 100 });
  const x = E.arriXML(fr, { model: 'Alexa Mini LF', modeName: 'LF 16:9 UHD' });
  assert.strictEqual(E.arriFlavour('ARRI', 'Alexa Mini LF'), 'legacy');
  assert.ok(x.includes('<type>ALEXA Mini LF</type>'));
  assert.ok(x.includes('<sensor>4K</sensor>'));
  assert.ok(x.includes('<hres>3840</hres>') && x.includes('<vres>2160</vres>'));
  assert.ok(x.includes('<color>user</color>'));
  // FLT: 3584 wide, offset 128 → 0.0333…; we compute 3586 → offset 127
  const left = +x.split('<!-- Top Line -->')[1].match(/<left>([\d.]+)<\/left>/)[1];
  near(left, 128 / 3840, 0.001, 'left fraction');
  assert.strictEqual(E.arriFlavour('RED', 'Komodo'), null);
});

t('ARRI FLT rounding — ALEXA 265 OG 2.39 @90% = 5904 x 2474 (FLT)', () => {
  const fr = E.computeFrame({ px: [6560, 3100], mm: [54.12, 25.58], pitch: 8.25, ratio: E.standardRatio(2.39), safety: 90, rounding: 'arri' });
  assert.deepStrictEqual([fr.extraction.w, fr.extraction.h], [5904, 2474]);
  near(fr.extraction.mmW, 48.71, 0.005, 'mm w'); near(fr.extraction.mmH, 20.41, 0.005, 'mm h');
  near(fr.extraction.mmDiag, 52.81, 0.005, 'image circle');
  assert.strictEqual(fr.extraction.w * fr.extraction.h, 14606496);
  const x = E.arriXML(fr, { model: 'Alexa 265', modeName: '6.5K Open Gate' });
  assert.ok(x.includes('<top>0.10096774193548387</top>') && x.includes('<left>0.05</left>') && x.includes('<aspect>2.12</aspect>'));
});

t('ARRI FLT rounding — ALEXA 35 OG 1.85 @90% = 4148 x 2242 (FLT)', () => {
  const fr = E.computeFrame({ px: [4608, 3164], mm: [27.99, 19.22], pitch: 6.075, ratio: E.standardRatio(1.85), safety: 90, rounding: 'arri' });
  assert.deepStrictEqual([fr.extraction.w, fr.extraction.h], [4148, 2242]);
  near(fr.extraction.mmW, 25.20, 0.005, 'mm w'); near(fr.extraction.mmH, 13.62, 0.005, 'mm h');
  near(fr.extraction.mmDiag, 28.65, 0.005, 'image circle');
  assert.strictEqual(fr.extraction.w * fr.extraction.h, 9299816);
});

t('ARRI FLT rounding — ALEXA Mini LF UHD 1.66 @100% = 3584 x 2160 (FLT)', () => {
  const fr = E.computeFrame({ px: [3840, 2160], mm: [31.68, 17.82], ratio: E.standardRatio(1.66), safety: 100, rounding: 'arri' });
  assert.deepStrictEqual([fr.extraction.w, fr.extraction.h], [3584, 2160]);
  const x = E.arriXML(fr, { model: 'Alexa Mini LF', modeName: 'LF 16:9 UHD' });
  assert.ok(x.split('<!-- Top Line -->')[1].includes('<left>0.03333333333333333</left>'));
});

t('Additional frameline fitted inside the main extraction', () => {
  const base = { px: [4608, 3164], mm: [27.99, 19.22], pitch: 6.075 };
  const main = E.computeFrame(Object.assign({ ratio: 2, safety: 95 }, base));
  const x = E.computeFrame(Object.assign({ ratio: E.standardRatio(1.66), safety: 100, within: main.extractionFloat }, base));
  near(x.extractionFloat.h, main.extractionFloat.h, 1e-6, 'same height as the extraction');
  assert.ok(x.extraction.w < main.extraction.w);
  const scal = x.extractionFloat.w / E.computeFrame(Object.assign({ ratio: E.standardRatio(1.66), safety: 100 }, base)).extractionFloat.w;
  near(x.sourceScale, scal, 1e-9, 'ARRI scaling vs source');
});

t('Lens coverage', () => {
  const c = E.lensCoverage(23.76, 13.37, 28.5);
  assert.ok(c.covers);
  const c2 = E.lensCoverage(28.25, 18.17, 28.5);
  assert.ok(!c2.covers && c2.pctArea > 90 && c2.pctArea < 100);
});

console.log(`\n${n} tests passed`);
