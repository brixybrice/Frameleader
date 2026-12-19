/* Frameleader engine — pure calculation, no DOM. Works in the browser (window.FramingEngine) and in Node (require). */
(function (root) {
  'use strict';

  const round = Math.round;

  /** Parse a ratio: 2, "2.00", "2.39:1", "16:9", "16/9", "1.85" → number. */
  function parseRatio(v) {
    if (typeof v === 'number') return v;
    const s = String(v).trim().replace(',', '.');
    const m = s.match(/^([\d.]+)\s*[:/x]\s*([\d.]+)$/);
    if (m) return parseFloat(m[1]) / parseFloat(m[2]);
    const n = parseFloat(s);
    return isFinite(n) && n > 0 ? n : NaN;
  }

  /** ARRI FLT / DCI exact values behind the rounded names: 2.39 = 2048/858 (DCI scope), 1.66 = 2048/1234.
   *  Verified against FLT-5.3.6 XMLs (ALEXA 265 2.39 @90 %, ALEXA Mini LF 1.66). Other ratios are left as typed. */
  const STD_RATIOS = [[2.39, 2048 / 858], [1.66, 2048 / 1234]];
  function standardRatio(r) {
    for (const [name, exact] of STD_RATIOS) if (Math.abs(r - name) < 1e-9) return exact;
    return r;
  }

  /** Largest rectangle of aspect `r` fitting in w×h (floats). */
  function fitRatio(w, h, r) {
    return (w / h > r) ? { w: h * r, h: h } : { w: w, h: w / r };
  }

  /** Scale a w×h rect to fit (contain) or cover a box. */
  function scaleTo(w, h, bw, bh, cover) {
    const k = cover ? Math.max(bw / w, bh / h) : Math.min(bw / w, bh / h);
    return k;
  }

  const diag = (w, h) => Math.sqrt(w * w + h * h);

  /** Round a native-px rectangle derived from a float size.
   *  - 'width'   : width rounded, height derived from rounded width (matches ARRI-style frameleader numbers)
   *  - 'nearest' : both rounded independently
   *  - 'even'    : both rounded to the nearest even number (safer for subsampled codecs) */
  function roundRect(w, h, sq, ratio, mode) {
    if (mode === 'even') return { w: 2 * round(w / 2), h: 2 * round(h / 2) };
    if (mode === 'nearest') return { w: round(w), h: round(h) };
    const rw = round(w);
    // height from the desqueezed width so the ratio is respected after rounding
    const rh = isFinite(ratio) ? Math.floor((rw * sq) / ratio + 0.5) : round(h);
    return { w: rw, h: Math.min(rh, Math.ceil(h - 1e-9)) }; // never taller than the available float height (rounded up)
  }

  /**
   * Main calculation for one camera group.
   * @param {object} p { px:[W,H], mm:[MW,MH], squeeze, ratio, safety (0..1 or %), rounding }
   */
  function computeFrame(p) {
    const W = +p.px[0], H = +p.px[1];
    const MW = p.mm ? +p.mm[0] : NaN, MH = p.mm ? +p.mm[1] : NaN;
    const sq = +p.squeeze || 1;
    const ratio = parseRatio(p.ratio);
    let s = +p.safety; if (s > 1) s = s / 100; if (!(s > 0)) s = 1;
    const rounding = p.rounding || 'width';

    const Wd = W * sq; // desqueezed source width
    // in desqueezed space; p.within = { w, h } (native px) fits the ratio inside that centred area instead of the whole source
    const fitD = p.within ? fitRatio(p.within.w * sq, p.within.h, ratio) : fitRatio(Wd, H, ratio);
    const frameF = { w: fitD.w / sq, h: fitD.h }; // native px floats
    const extrF = { w: frameF.w * s, h: frameF.h * s };

    // 'arri' = ARRI FLT: whole, symmetric margins; size = source − 2 × margin (e.g. ALEXA 265 2.39 @90 % → 5904 x 2474)
    const arriRect = (r) => ({ w: W - 2 * Math.round((W - r.w) / 2), h: H - 2 * Math.round((H - r.h) / 2) });
    const frame = rounding === 'arri' ? arriRect(frameF) : roundRect(frameF.w, frameF.h, sq, ratio, rounding);
    const extr = rounding === 'arri' ? arriRect(extrF) : roundRect(extrF.w, extrF.h, sq, ratio, rounding);

    // mm per native px: manufacturer photosite pitch when known (ARRI FLT computes mm = px × pitch), else sensor mm / px
    const pitchX = p.pitch ? p.pitch / 1000 : MW / W, pitchY = p.pitch ? p.pitch / 1000 : MH / H;
    const mmOf = (r) => ({ w: r.w * pitchX, h: r.h * pitchY });
    const withMm = (r) => {
      const m = mmOf(r);
      // ARRI (pitch known): image circle from the mm rounded to 0.01, like FLT (25.20 × 13.62 → 28.65)
      const r2 = (v) => Math.round(v * 100) / 100;
      return Object.assign({}, r, { mmW: m.w, mmH: m.h, mmDiag: p.pitch ? diag(r2(m.w), r2(m.h)) : diag(m.w, m.h),
        wd: round(r.w * sq), ratioReal: (r.w * sq) / r.h,
        pctSource: (r.w * r.h) / (W * H) * 100,
        left: (W - r.w) / 2, top: (H - r.h) / 2 });
    };

    return {
      input: { W, H, MW, MH, squeeze: sq, ratio, safety: s, rounding },
      sourceScale: extrF.w * sq / fitRatio(Wd, H, ratio).w, // extraction vs the largest rectangle of this ratio on the source (ARRI "scaling")
      source: { w: W, h: H, wd: round(Wd), mmW: MW, mmH: MH, mmDiag: diag(MW, MH), ratio: W / H, ratioDesq: Wd / H },
      frame: withMm(frame),
      extraction: withMm(extr),
      frameFloat: frameF,
      extractionFloat: extrF,
      pitchUm: { x: pitchX * 1000, y: pitchY * 1000 },
    };
  }

  /**
   * Place the (desqueezed) camera image into an output raster.
   * mode: 'fit'        = whole camera image scaled to fit, letter/pillar-boxed ("camera full frame")
   *       'fill'       = whole camera image scaled to cover the output (cropped)
   *       'frame'      = framelines (100%) fit the output
   *       'extraction' = extraction (safety) fits inside the output
   *       'hadj'       = horizontally adjusted: extraction width = output width (vertical may be cropped or barred)
   * Returns rects in output pixels (x,y,w,h), all centred.
   */
  function computeOutput(fr, out) {
    let OW = +out.px[0], OH = +out.px[1];
    const sq = fr.input.squeeze, s = fr.input.safety;
    const src = { w: fr.source.w * sq, h: fr.source.h };
    if (!(OW > 0 && OH > 0)) { OW = round(src.w); OH = round(src.h); }
    const frm = { w: fr.frameFloat.w * sq, h: fr.frameFloat.h };
    const ext = { w: fr.extractionFloat.w * sq, h: fr.extractionFloat.h };
    const mode = out.mode || 'fit'; // 'all' = whole camera image fitted, every zone visible (no blanking)
    const ref = mode === 'frame' ? frm : (mode === 'extraction' || mode === 'hadj') ? ext : src;
    // 'hadj' = horizontally adjusted: the extraction's left/right edges sit on the output's left/right edges
    const k = mode === 'hadj' ? OW / ref.w : scaleTo(ref.w, ref.h, OW, OH, mode === 'fill');
    const rect = (r) => {
      const w = r.w * k, h = r.h * k;
      return { x: (OW - w) / 2, y: (OH - h) / 2, w, h };
    };
    const image = rect(src), frame = rect(frm), extraction = rect(ext);
    const safe = rect({ w: src.w * s, h: src.h * s });
    const clip = (r) => {
      const x0 = Math.max(0, r.x), y0 = Math.max(0, r.y);
      const x1 = Math.min(OW, r.x + r.w), y1 = Math.min(OH, r.y + r.h);
      return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
    };
    const ri = (r) => ({ x: round(r.x), y: round(r.y), w: round(r.w), h: round(r.h) });
    const visImage = clip(image), visExtr = clip(extraction);
    return {
      w: OW, h: OH, mode, scale: k,
      image: ri(image), frame: ri(frame), extraction: ri(extraction), safe: ri(safe),
      imageF: image, frameF: frame, extractionF: extraction, safeF: safe,
      visibleImage: ri(visImage), visibleExtraction: ri(visExtr),
      // blanking needed to show only the extraction (letterbox bars), in output px
      blanking: { top: round(visExtr.y), bottom: round(OH - visExtr.y - visExtr.h),
                  left: round(visExtr.x), right: round(OW - visExtr.x - visExtr.w) },
      // bars outside the camera image (pillar/letterbox of the whole image)
      bars: { top: round(visImage.y), bottom: round(OH - visImage.y - visImage.h),
              left: round(visImage.x), right: round(OW - visImage.x - visImage.w) },
      extractionCropped: extraction.w > OW + 0.5 || extraction.h > OH + 0.5,
    };
  }

  /** Fraction (0..1) of a centred rectangle w×h covered by a centred circle of diameter d. */
  function rectCircleCoverage(w, h, d, n) {
    const r = d / 2, hw = w / 2, hh = h / 2;
    if (diag(w, h) <= d) return 1;
    n = n || 300;
    let inside = 0;
    for (let i = 0; i < n; i++) {
      const x = -hw + (i + 0.5) * w / n;
      // analytic in y for this column
      const yy = r * r - x * x;
      if (yy <= 0) continue;
      const ylim = Math.min(hh, Math.sqrt(yy));
      inside += (2 * ylim) / h;
    }
    return inside / n;
  }

  /** Coverage report of rect (mm) by lens circle. */
  function lensCoverage(mmW, mmH, circle) {
    const d = diag(mmW, mmH);
    const pct = rectCircleCoverage(mmW, mmH, circle) * 100;
    return { diag: d, circle, covers: circle >= d - 1e-9, margin: circle - d, pctArea: pct };
  }

  const fmt = {
    n: (v, d = 2) => (isFinite(v) ? Number(v).toFixed(d) : '—'),
    px: (w, h) => `${round(w)} x ${round(h)} px`,
    mm: (w, h) => `${Number(w).toFixed(2)} x ${Number(h).toFixed(2)} mm`,
    ratio: (r) => (isFinite(r) ? `${r.toFixed(2)} : 1` : '—'),
    squeeze: (s) => `${(+s).toFixed(s % 1 ? (String(s).split('.')[1] || '').length > 1 ? 2 : 1 : 1)}x`,
    pct: (v, d = 2) => `${Number(v).toFixed(d)}%`,
  };

  // ───────────────────────────────────────────── ARRI frame line XML (camera-loadable)
  /** Which XML flavour a given ARRI model takes: 'v22' (ALEXA 35 / 265, FLT "framelines version 2.2")
   *  or 'legacy' (ALEXA Mini / Mini LF: camera block + shading rects). null = not an ARRI camera. */
  function arriFlavour(brand, model) {
    if (String(brand).toUpperCase() !== 'ARRI') return null;
    return /mini/i.test(model) ? 'legacy' : 'v22';
  }

  /** Legacy <sensor> tag (ALEXA Mini / Mini LF). UHD/4K readouts are tagged "4K" by ARRI FLT. Heuristic. */
  function arriSensorTag(modeName, W) {
    if (W >= 3800 && W <= 4100) return '4K';
    const m = String(modeName).match(/(\d(?:\.\d)?K)/i);
    if (m) return m[1].toUpperCase();
    return W <= 2048 ? 'HD' : '';
  }

  const ARRI_PREFIX = { 'alexa 35': 'A35', 'alexa mini lf': 'AMLF', 'alexa mini': 'AM', 'alexa 265': 'A265' };

  /** Suggested file name, ARRI FLT style: A35_4.6K-3x2-OG_4.6K_1.0.xml */
  function arriFileName(model, modeName, px, squeeze, ratio, safety) {
    const pre = ARRI_PREFIX[String(model).toLowerCase()] || String(model).replace(/\W+/g, '');
    const mode = String(modeName).replace(/:/g, 'x').replace(/[^\w.x]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    const sq = (+squeeze || 1).toFixed(1);
    return `${pre}_${mode}_${px[0]}x${px[1]}_${(+ratio).toFixed(2)}_Scal${Math.round(safety * 100)}_${sq}.xml`;
  }

  /**
   * Build an ARRI frame line XML for the extraction rectangle of computeFrame().
   * Fractions are offsets / clip resolution, symmetric (as ARRI FLT writes them).
   * opts: { brand, model, modeName, codec, lineWidth, shading, centerMarker, name }
   */
  function arriXML(fr, opts) {
    const flavour = arriFlavour(opts.brand || 'ARRI', opts.model);
    const W = fr.source.w, H = fr.source.h;
    const e = fr.extraction;
    // ARRI FLT: integer offsets rounded from the exact (float) frame line, symmetric on both sides
    const offL = Math.round((W - fr.extractionFloat.w) / 2), offT = Math.round((H - fr.extractionFloat.h) / 2);
    const fl = offL / W, ft = offT / H;
    const lw = opts.lineWidth || 4;
    const shading = opts.shading != null ? opts.shading : 0.5;
    const ratio = fr.input.ratio, scal = +(fr.input.safety * 100).toFixed(6);
    const name = opts.name || `AspectRatio:${ratio.toFixed(2)}:1_Scal${+scal.toFixed(2)}`;
    const sq = fr.input.squeeze;
    const n = (v) => String(+v);
    const now = new Date();
    const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${now.toTimeString().slice(0, 8)}`;
    const info = [
      `Generated by Frameleader`,
      `creation time: ${stamp}(user time)`,
      `camera model:                       ${opts.model}`,
      `recording format:                   ${opts.modeName}`,
      `recording codec:                    ${opts.codec || ''}`,
      `lens squeeze factor:                ${sq.toFixed(2)}x`,
      `recording file active image pixel h: ${W}`,
      `recording file active image pixel v: ${H}`,
      `sensor active image dimension mm h:  ${isFinite(fr.source.mmW) ? fr.source.mmW.toFixed(2) : ''}`,
      `sensor active image dimension mm v:  ${isFinite(fr.source.mmH) ? fr.source.mmH.toFixed(2) : ''}`,
      `recording file active image aspect ratio: ${(W / H).toFixed(10)}`,
      ``,
      `+++formatA+++`,
      `aspect ratio: ${ratio.toFixed(10)}`,
      `style: Full Box`,
      `line width: ${lw}`,
      `scaling: ${scal.toFixed(2)}`,
      `format name: ${name}`,
      `frame line width: ${W - 2 * offL} px`,
      `frame line height: ${H - 2 * offT} px`,
      `frame line offset left: ${offL} px`,
      `frame line offset top: ${offT} px`,
    ];
    // additional framelines (ALEXA v2.2: formatB / formatC)
    const extras = (flavour === 'legacy' ? [] : (opts.extras || [])).slice(0, 2).map((x, i) => {
      const xr = x.fr || x, oL = Math.round((W - xr.extractionFloat.w) / 2), oT = Math.round((H - xr.extractionFloat.h) / 2);
      const xs = +(xr.sourceScale * 100).toFixed(6);
      return { fmt: i ? 'formatC' : 'formatB', fl: oL / W, ft: oT / H, oL, oT, ratio: xr.input.ratio, scal: xs,
        name: x.name || `AspectRatio:${xr.input.ratio.toFixed(2)}:1_Scal${+xs.toFixed(2)}` };
    });
    extras.forEach((x) => info.push('', `+++${x.fmt}+++`, `aspect ratio: ${x.ratio.toFixed(10)}`, `style: Full Box`, `line width: ${lw}`, `scaling: ${x.scal.toFixed(2)}`,
      `format name: ${x.name}`, `frame line width: ${W - 2 * x.oL} px`, `frame line height: ${H - 2 * x.oT} px`, `frame line offset left: ${x.oL} px`, `frame line offset top: ${x.oT} px`));
    const lines = (indent, color, fmt, ft, fl) => {
      fmt = fmt || 'formatA'; ft = ft == null ? ftA : ft; fl = fl == null ? flA : fl;
      const c = color ? `\n${indent}\t<color>${color}</color>` : '';
      return [
        `${indent}<!-- Top Line -->\n${indent}<line framelineRect="${fmt}">\n${indent}\t<top>${n(ft)}</top>\n${indent}\t<left>${n(fl)}</left>\n${indent}\t<right>${n(fl)}</right>\n${indent}\t<width>${lw}</width>${c}\n${indent}</line>`,
        `${indent}<!-- Bottom Line -->\n${indent}<line framelineRect="${fmt}">\n${indent}\t<bottom>${n(ft)}</bottom>\n${indent}\t<left>${n(fl)}</left>\n${indent}\t<right>${n(fl)}</right>\n${indent}\t<width>${lw}</width>${c}\n${indent}</line>`,
        `${indent}<!-- Left Line -->\n${indent}<line framelineRect="${fmt}">\n${indent}\t<top>${n(ft)}</top>\n${indent}\t<bottom>${n(ft)}</bottom>\n${indent}\t<left>${n(fl)}</left>\n${indent}\t<width>${lw}</width>${c}\n${indent}</line>`,
        `${indent}<!-- Right Line -->\n${indent}<line framelineRect="${fmt}">\n${indent}\t<top>${n(ft)}</top>\n${indent}\t<bottom>${n(ft)}</bottom>\n${indent}\t<right>${n(fl)}</right>\n${indent}\t<width>${lw}</width>${c}\n${indent}</line>`,
      ].join('\n');
    };
    const ftA = ft, flA = fl;
    const out = ['<?xml version="1.0" encoding="UTF-8"?>', ''];
    if (flavour === 'legacy') {
      out.push(...info.map((l) => `<!-- ${l} -->`), '', '');
      const rect = (label, t, b, l, r) => `\t<!-- formatA ${label} dimming -->\n\t<rect>\n\t\t<top>${n(t)}</top>\n\t\t<bottom>${n(b)}</bottom>\n\t\t<left>${n(l)}</left>\n\t\t<right>${n(r)}</right>\n\t\t<border>\n\t\t\t<width>0</width>\n\t\t\t<color>black</color>\n\t\t</border>\n\t\t<fill>\n\t\t\t<color>black</color>\n\t\t\t<opacity>${shading.toFixed(2)}</opacity>\n\t\t</fill>\n\t</rect>`;
      out.push('<framelines>',
        `\t<camera>\n\t\t<type>ALEXA ${String(opts.model).replace(/^alexa\s*/i, '')}</type>\n\t\t<sensor>${opts.sensor || arriSensorTag(opts.modeName, W)}</sensor>\n\t\t<aspect>${(W / H).toFixed(2)}</aspect>\n\t\t<hres>${W}</hres>\n\t\t<vres>${H}</vres>\n\t</camera>`,
        `\t<!-- surround view opacity -->\n\t<surround>\n\t\t<opacity>0</opacity>\n\t</surround>`,
        '\t<!-- Shading formatA -->',
        rect('top', 0, 1 - ft, 0, 0), rect('bottom', 1 - ft, 0, 0, 0),
        rect('left', ft, ft, 0, 1 - fl), rect('right', ft, ft, 1 - fl, 0),
        '\t<!-- Frame Line formatA-->',
        `\t<framelineName framelineRect="formatA">${name}</framelineName>`,
        lines('\t\t', 'user'),
        '</framelines>');
    } else {
      out.push('<!-- ', '++++++++++++++++++++++++++++++++++++', '', ...info, '', '+++++++++++++++++++++++++++++++++++ ', '-->', '', '');
      out.push(`<framelines version='2.2'>`,
        `\t<camera>\n\t\t<aspect>${(W / H).toFixed(2)}</aspect>\n\t</camera>`,
        '\t<!-- Frame Line formatA-->',
        `\t<framelineName framelineRect="formatA">${name}</framelineName>`,
        '\t<!-- Frame Line Scaling formatA-->',
        `\t<framelineScaling framelineRect="formatA">${scal.toFixed(15)}</framelineScaling>`,
        lines('\t\t'));
      extras.forEach((x) => out.push(`\t<!-- Frame Line ${x.fmt}-->`, `\t<framelineName framelineRect="${x.fmt}">${x.name}</framelineName>`,
        `\t<!-- Frame Line Scaling ${x.fmt}-->`, `\t<framelineScaling framelineRect="${x.fmt}">${x.scal.toFixed(15)}</framelineScaling>`, lines('\t\t', null, x.fmt, x.ft, x.fl)));
      if (opts.centerMarker) out.push(`\t<!-- Center Marker -->\n\t<centerMarker>\n\t\t<left>0.5</left>\n\t\t<top>0.5</top>\n\t\t<width>${lw}</width>\n\t</centerMarker>`);
      out.push('</framelines>');
    }
    return out.join('\n') + '\n';
  }

  const api = { standardRatio, parseRatio, fitRatio, computeFrame, computeOutput, rectCircleCoverage, lensCoverage, diag, fmt, arriFlavour, arriXML, arriFileName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FramingEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
