/* Frameleader renderer — frameleaders (canvas), sensor coverage (SVG), document pages (canvas), TIFF encoder.
 * Depends on FramingEngine (engine.js). */
(function (root) {
  'use strict';
  const E = root.FramingEngine;
  const FONT = '"Helvetica Neue", Helvetica, Arial, sans-serif';

  // ───────────────────────────────────────────────────────────── helpers
  function setFont(ctx, size, weight) { ctx.font = `${weight || 400} ${Math.max(1, size)}px ${FONT}`; }

  function hatch(ctx, rect, u, color, bg) {
    ctx.save();
    ctx.beginPath(); ctx.rect(rect.x, rect.y, rect.w, rect.h); ctx.clip();
    ctx.fillStyle = bg; ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    ctx.strokeStyle = color; ctx.lineWidth = 5 * u;
    const step = 13 * u;
    ctx.beginPath();
    for (let d = -rect.h; d < rect.w + rect.h; d += step) {
      ctx.moveTo(rect.x + d, rect.y + rect.h);
      ctx.lineTo(rect.x + d + rect.h, rect.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function siemens(ctx, cx, cy, r, spokes, color) {
    const n = Math.max(4, spokes | 0);
    ctx.save(); ctx.fillStyle = color;
    for (let i = 0; i < n; i += 2) {
      const a0 = (i / n) * Math.PI * 2 - Math.PI / 2, a1 = ((i + 1) / n) * Math.PI * 2 - Math.PI / 2;
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, r, a0, a1); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  function tri(ctx, ax, ay, bx, by, cx, cy) { ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(cx, cy); ctx.closePath(); ctx.fill(); }

  function markers(ctx, r, style, sides, u, color) {
    if (!style || style === 'none') return;
    ctx.save(); ctx.fillStyle = color; ctx.strokeStyle = color;
    const big = style === 'hourglass' ? 1.7 : 1;
    const s = 26 * u * big, h = 22 * u * big;
    const doTB = sides !== 'lr', doLR = sides === 'all' || sides === 'lr';
    const xs = [r.x + r.w * 0.17, r.x + r.w * 0.83];
    const ys = [r.y + r.h * 0.2, r.y + r.h * 0.8];
    if (style === 'triangles') {
      // tip on the frameline, pointing outward
      if (doTB) xs.forEach((x) => {
        tri(ctx, x, r.y, x - s / 2, r.y + h, x + s / 2, r.y + h);
        tri(ctx, x, r.y + r.h, x - s / 2, r.y + r.h - h, x + s / 2, r.y + r.h - h);
      });
      if (doLR) ys.forEach((y) => {
        tri(ctx, r.x, y, r.x + h, y - s / 2, r.x + h, y + s / 2);
        tri(ctx, r.x + r.w, y, r.x + r.w - h, y - s / 2, r.x + r.w - h, y + s / 2);
      });
    } else if (style === 'hourglass') {
      // two triangles tip-to-tip, the waist sitting exactly on the frameline
      const hg = (x, y, vertical) => {
        ctx.lineWidth = Math.max(1, u);
        if (!vertical) {
          tri(ctx, x - s / 2, y - h * 1.6, x + s / 2, y - h * 1.6, x, y);
          tri(ctx, x - s / 2, y + h * 1.6, x + s / 2, y + h * 1.6, x, y);
          ctx.beginPath(); ctx.moveTo(x - s * 0.6, y); ctx.lineTo(x + s * 0.6, y); ctx.stroke();
        } else {
          tri(ctx, x - h * 1.6, y - s / 2, x - h * 1.6, y + s / 2, x, y);
          tri(ctx, x + h * 1.6, y - s / 2, x + h * 1.6, y + s / 2, x, y);
          ctx.beginPath(); ctx.moveTo(x, y - s * 0.6); ctx.lineTo(x, y + s * 0.6); ctx.stroke();
        }
      };
      if (doTB) xs.forEach((x) => { hg(x, r.y, false); hg(x, r.y + r.h, false); });
      if (doLR) ys.forEach((y) => { hg(r.x, y, true); hg(r.x + r.w, y, true); });
    } else if (style === 'corners') {
      const L = 40 * u; ctx.lineWidth = 3 * u; const o = 12 * u;
      [[r.x + o, r.y + o, 1, 1], [r.x + r.w - o, r.y + o, -1, 1], [r.x + o, r.y + r.h - o, 1, -1], [r.x + r.w - o, r.y + r.h - o, -1, -1]]
        .forEach(([x, y, dx, dy]) => { ctx.beginPath(); ctx.moveTo(x, y + dy * L); ctx.lineTo(x, y); ctx.lineTo(x + dx * L, y); ctx.stroke(); });
    }
    ctx.restore();
  }

  /**
   * Margin arrow from the picture edge (x0,y0) to the extraction (x1,y1), with its value.
   * The value sits in the margin when it fits there, else just inside the extraction: it is never cut by the picture edge.
   */
  function dimArrow(ctx, x0, y0, x1, y1, label, u, color) {
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy); if (!(len > 0)) return;
    const vertical = Math.abs(dy) > Math.abs(dx), dir = Math.sign(vertical ? dy : dx);
    ctx.save(); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2 * u;
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    const a = Math.atan2(dy, dx), hs = Math.min(12 * u, len * 0.7);
    tri(ctx, x1, y1, x1 - hs * Math.cos(a - 0.4), y1 - hs * Math.sin(a - 0.4), x1 - hs * Math.cos(a + 0.4), y1 - hs * Math.sin(a + 0.4));
    const fs = 20 * u, h = 24 * u, gap = 5 * u;
    setFont(ctx, fs, 600); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const w = ctx.measureText(label).width + 10 * u;
    let x, y; // label centre
    if (vertical) {
      const fits = len >= h + gap * 2;
      x = fits ? x0 + gap + w / 2 : x0;
      y = fits ? (y0 + y1) / 2 : y1 + dir * (gap + h / 2);
    } else {
      const fits = len >= w + gap * 2;
      x = fits ? (x0 + x1) / 2 : x1 + dir * (gap + w / 2);
      y = fits ? y0 - gap - h / 2 : y0;
    }
    ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fillRect(x - w / 2, y - h / 2, w, h);
    ctx.fillStyle = color; ctx.fillText(label, x, y + fs * 0.05);
    ctx.restore();
  }

  function richLine(ctx, x, y, parts, size) {
    // parts: [[text, weight], ...]
    let cx = x;
    parts.forEach(([t, w]) => { setFont(ctx, size, w); ctx.fillText(t, cx, y); cx += ctx.measureText(t).width; });
  }

  // ───────────────────────────────────────────────────────────── frameleader
  /**
   * Draw a frameleader.
   * L = { W, H: raster size (native px); sq: squeeze applied to drawing (1 for outputs);
   *       image, frame, extraction, safe: rects in desqueezed drawing space;
   *       style: {...}; texts: {...} }
   * scale: preview scale (canvas = W*scale × H*scale).
   */
  function drawLeader(canvas, L, scale) {
    scale = scale || 1;
    const sq = L.sq || 1;
    canvas.width = Math.max(1, Math.round(L.W * scale));
    canvas.height = Math.max(1, Math.round(L.H * scale));
    const ctx = canvas.getContext('2d');
    const st = L.style || {}, tx = L.texts || {};
    const Wd = L.W * sq, H = L.H;
    const u = (H / 1080) * (st.uiScale || 1); // unit relative to a 1080-high raster
    ctx.setTransform(scale / sq, 0, 0, scale, 0, 0); // draw in desqueezed space

    const line = st.lineColor || '#555';
    const bg = st.background || '#ffffff';
    // 1. outside the camera image: black bars, or left transparent (no picture there, and no blanking either)
    if (!st.transparentBars) { ctx.fillStyle = st.barsColor || '#000'; ctx.fillRect(0, 0, Wd, H); }
    // 2. camera image area
    const zone = st.hatchZone === 'frame' ? L.frame : st.hatchZone === 'safe' ? L.safe : st.hatchZone === 'none' ? L.image : L.extraction;
    if (st.hatchZone === 'none') { ctx.fillStyle = bg; ctx.fillRect(L.image.x, L.image.y, L.image.w, L.image.h); }
    else hatch(ctx, L.image, u, st.hatchColor || '#c4c4c4', bg);
    // clear area
    const clr = intersect(zone, L.image);
    const clrZone = clr;
    ctx.fillStyle = bg; ctx.fillRect(clr.x, clr.y, clr.w, clr.h);
    // text zone: the part of the extraction that really is in the raster (outputs may crop the camera image),
    // minus the room taken by the hourglass markers
    const vis = intersect(intersect(clr, { x: 0, y: 0, w: Wd, h: H }), L.extraction);
    const hgTB = st.markers === 'hourglass' && st.markerSides !== 'lr', hgLR = st.markers === 'hourglass' && (st.markerSides || 'all') !== 'tb';
    const T = { x: vis.x + (hgLR ? 26 * u : 0), y: vis.y + (hgTB ? 46 * u : 0), w: vis.w - (hgLR ? 52 * u : 0), h: vis.h - (hgTB ? 92 * u : 0) };
    // 3. blanking bars at the framelines (dailies style)
    if (st.blanking) {
      const e = L.extraction;
      // bars cover the camera image outside the extraction (or outside it within the clear zone when that zone is larger)
      const clr = (st.hatchZone === 'extraction' || st.hatchZone === 'none') ? intersect(L.image, { x: 0, y: 0, w: Wd, h: H }) : clrZone;
      ctx.fillStyle = st.barsColor || '#000';
      const top = intersect({ x: clr.x, y: clr.y, w: clr.w, h: Math.max(0, e.y - clr.y) }, clr);
      const bot = intersect({ x: clr.x, y: e.y + e.h, w: clr.w, h: Math.max(0, clr.y + clr.h - e.y - e.h) }, clr);
      const lft = intersect({ x: clr.x, y: clr.y, w: Math.max(0, e.x - clr.x), h: clr.h }, clr);
      const rgt = intersect({ x: e.x + e.w, y: clr.y, w: Math.max(0, clr.x + clr.w - e.x - e.w), h: clr.h }, clr);
      [top, bot, lft, rgt].forEach((r) => r.w > 0 && r.h > 0 && ctx.fillRect(r.x, r.y, r.w, r.h));
    }
    // 4. outlines
    const lw = Math.max(1, (st.lineWidth || 2) * u);
    ctx.lineWidth = lw; ctx.strokeStyle = line;
    if (st.hatchZone !== 'none') strokeRect(ctx, clr, lw);
    if (st.frameOutline && (st.hatchZone !== 'frame' || st.zoneLabels || st.outputFrame)) {
      ctx.save(); ctx.setLineDash([14 * u, 10 * u]); ctx.strokeStyle = st.frameColor || '#8a6fd1'; strokeRect(ctx, L.frame, lw); ctx.restore();
    }
    if (st.extractionOutline && (st.hatchZone !== 'extraction' || st.zoneLabels || st.outputFrame)) { ctx.save(); ctx.strokeStyle = st.extractionColor || '#d24b4b'; strokeRect(ctx, L.extraction, lw); ctx.restore(); }
    strokeRect(ctx, L.image, lw);
    // 4b. zone labels (output mode "all zones visible"): one coloured tag per outline
    if (st.zoneLabels && tx.zones) {
      const zs = 17 * u * (st.textScale || 1), zp = 6 * u;
      const tag = (txt, x, y, color, align) => {
        if (!txt) return;
        setFont(ctx, zs, 600); const w = ctx.measureText(txt).width + zp * 2;
        const x0 = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
        ctx.save(); ctx.fillStyle = bg; ctx.fillRect(x0, y - zs * 0.95, w, zs * 1.35);
        ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.fillText(txt, x0 + zp, y); ctx.restore();
      };
      const I = L.image, F = L.frame, X = L.extraction, m = 10 * u + lw;
      const zx = X.x + X.w / 2; // centred: clear of the edge markers and the margin arrows
      tag(tx.zones.image, zx, I.y + I.h - m - zs * 0.3, line, 'center');
      const fAbove = F.y - I.y > zs * 1.6;
      tag(tx.zones.frame, zx, fAbove ? F.y - zs * 0.45 : F.y + m + zs, st.frameColor || '#8a6fd1', 'center');
      const xBelow = I.y + I.h - (X.y + X.h) > zs * 1.6 * (tx.zones.image ? 2.2 : 1);
      tag(tx.zones.extraction, zx, xBelow ? X.y + X.h + zs * 1.25 : X.y + X.h - m - zs * 0.3, st.extractionColor || '#d24b4b', 'center');
    }
    // 4c. additional framelines: outlines, then one legend block (no labels on the lines → nothing overlaps)
    const xs = L.extras || [];
    xs.forEach((x) => {
      ctx.save(); ctx.strokeStyle = x.color || '#2f86c9'; ctx.lineWidth = lw * 1.2;
      if (x.dashed) ctx.setLineDash([18 * u, 10 * u]);
      strokeRect(ctx, x.rect, lw * 1.2); ctx.restore();
    });
    if (xs.some((x) => x.label)) {
      // stacked under the ratio tag, right-aligned in the clear zone
      const fsT = 26 * u * (st.textScale || 1), padT = 22 * u;
      const zs = 21 * u * (st.textScale || 1), lh = zs * 1.5, sw = 48 * u, gap = 10 * u;
      const right = T.x + T.w - padT * 2;
      let y = T.y + padT + fsT * 1.1 + (tx.tag ? fsT * 1.25 : 0) + zs * 0.4;
      setFont(ctx, zs, 600);
      const wMax = Math.max(...xs.map((x) => ctx.measureText(x.label || '').width)) + sw + gap;
      ctx.save(); ctx.globalAlpha = 0.88; ctx.fillStyle = bg;
      ctx.fillRect(right - wMax - 10 * u, y - zs * 0.2, wMax + 20 * u, lh * xs.length + zs * 0.3); ctx.restore();
      xs.forEach((x) => {
        if (!x.label) return;
        const by = y + lh * 0.62;
        ctx.save(); ctx.strokeStyle = x.color || '#2f86c9'; ctx.lineWidth = Math.max(lw * 1.4, 3 * u);
        if (x.dashed) ctx.setLineDash([10 * u, 6 * u]);
        ctx.beginPath(); ctx.moveTo(right - wMax, by - zs * 0.32); ctx.lineTo(right - wMax + sw, by - zs * 0.32); ctx.stroke(); ctx.restore();
        setFont(ctx, zs, 600); ctx.fillStyle = x.color || '#2f86c9'; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
        ctx.fillText(x.label, right, by); ctx.textAlign = 'left';
        y += lh;
      });
    }
    // 5. Siemens star (drawn in desqueezed space → ellipse in the native raster when squeezed)
    const e = L.extraction;
    const cx = e.x + e.w / 2, cy = e.y + e.h / 2;
    if (st.star !== false) siemens(ctx, cx, cy, e.h * (st.starSize || 0.26), st.starSpokes || 36, st.starColor || '#e2e2e2');
    if (st.centerCross) {
      const c = 30 * u; ctx.save(); ctx.strokeStyle = line; ctx.lineWidth = Math.max(1, 2 * u);
      ctx.beginPath(); ctx.moveTo(cx - c, cy); ctx.lineTo(cx + c, cy); ctx.moveTo(cx, cy - c); ctx.lineTo(cx, cy + c); ctx.stroke(); ctx.restore();
    }
    // 6. markers on the framelines
    const mt = st.markerTarget === 'frame' ? L.frame : e;
    markers(ctx, mt, st.markers, st.markerSides || 'all', u, st.markerColor || '#000');
    // 7. blanking dimension arrows (in native px values), away from the edge markers (17 / 83 %, 20 / 80 %)
    if (st.pixelArrows && tx.blanking) {
      const b = tx.blanking, col = st.arrowColor || '#d24b4b';
      const o = st.zoneLabels ? L.image : { x: 0, y: 0, w: Wd, h: H }; // what the margins are measured from
      const ax = cx + e.w * 0.2, ay = cy + e.h * 0.2;
      if (b.top > 0) dimArrow(ctx, ax, o.y, ax, e.y, `${b.top} px`, u, col);
      if (b.bottom > 0) dimArrow(ctx, ax, o.y + o.h, ax, e.y + e.h, `${b.bottom} px`, u, col);
      if (b.left > 0) dimArrow(ctx, o.x, ay, e.x, ay, `${b.left} px`, u, col);
      if (b.right > 0) dimArrow(ctx, o.x + o.w, ay, e.x + e.w, ay, `${b.right} px`, u, col);
    }
    // 8. texts
    ctx.fillStyle = st.textColor || '#000'; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    const fs = 26 * u * (st.textScale || 1);
    const pad = 22 * u;
    const line8 = (parts, y, size) => {
      const x = T.x + pad * 2, max = T.w - pad * 4;
      let w = measureRich(ctx, parts, size);
      if (w > max) { size *= max / w; w = max; }
      ctx.save(); ctx.globalAlpha = 0.9; ctx.fillStyle = bg; ctx.fillRect(x - 4 * u, y - size * 0.95, w + 8 * u, size * 1.25); ctx.restore();
      richLine(ctx, x, y, parts, size);
    };
    const headerRoom = hgTB ? 0 : vis.y - Math.max(0, L.image.y); // visible band above the extraction
    if (tx.header) {
      // in the hatched band above the clear zone if there is room, else inside the clear zone
      const room = headerRoom;
      const y = room > fs * 1.6 ? vis.y - fs * 0.55 : T.y + fs * 1.3;
      const tw = measureRich(ctx, tx.header, fs);
      ctx.save(); ctx.fillStyle = bg; ctx.fillRect(T.x + pad * 0.6, y - fs * 1.05, tw + pad * 0.8, fs * 1.4); ctx.restore();
      richLine(ctx, T.x + pad, y, tx.header, fs);
    }
    let ty = T.y + pad + fs * (tx.header && headerRoom <= fs * 1.6 ? 2.4 : 1.1);
    if (tx.label) { line8(tx.label, ty, fs * 1.15); ty += fs * 1.7; }
    if (tx.info && tx.info.length) {
      tx.info.forEach((l, i) => { line8([[l, i === 0 ? 700 : 400]], ty, fs * 0.9); ty += fs * 1.25; });
    }
    if (tx.tag) { setFont(ctx, fs * 1.15, 700); ctx.textAlign = 'right'; ctx.fillText(tx.tag, T.x + T.w - pad * 2, T.y + pad + fs * 1.1); ctx.textAlign = 'left'; }
    if (tx.stats && tx.stats.length) {
      let sy = T.y + T.h - pad - (hgTB ? 4 : 18) * u - (tx.stats.length - 1) * fs * 1.15;
      ctx.fillStyle = st.statsColor || '#444';
      tx.stats.forEach((l) => { line8([[l, 400]], sy, fs * 0.75); sy += fs * 1.15; });
      ctx.fillStyle = st.textColor || '#000';
    }
    // 9. watermark
    paintWatermark(ctx, st.watermark, vis, { x: 0, y: 0, w: Wd, h: H }, u);
    // 10. limits of the delivered raster (its surroundings are transparent, so the edge needs a line)
    if (st.outputFrame) {
      outputFrame(ctx, L, u);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return canvas;
  }

  const OUT_COLOR = '#006D78';
  const ratioName = (w, h) => {
    const r = w / h, known = [['16:9', 16 / 9], ['17:9', 256 / 135], ['4:3', 4 / 3], ['1:1', 1]].find((k) => Math.abs(k[1] - r) < 0.004);
    return known ? known[0] : `${r.toFixed(2)}:1`;
  };
  /** Border (inside the raster) + tag: same drawing in the delivered file and in the overscan view. */
  function outputFrame(ctx, L, u) {
    ctx.save(); ctx.setLineDash([]); ctx.strokeStyle = OUT_COLOR; ctx.lineWidth = 5 * u; strokeRect(ctx, { x: 0, y: 0, w: L.W, h: L.H }, 5 * u); ctx.restore();
    outputTag(ctx, L, u);
  }
  /** Solid tag naming the output raster: in the empty side / top bar when there is one, else in the bottom-right corner. */
  function outputTag(ctx, L, u) {
    const W = L.W, H = L.H, size = `${W} x ${H}`, ratio = ratioName(W, H), fs = 24 * u, p = 10 * u, edge = 5 * u;
    const barX = Math.max(0, L.image.x), barY = Math.max(0, L.image.y);
    ctx.save(); ctx.textBaseline = 'alphabetic'; setFont(ctx, fs, 700);
    const box = (lines, x, y) => { // x, y = top-left
      const w = Math.max(...lines.map((t) => ctx.measureText(t).width)) + p * 2, lh = fs * 1.25;
      ctx.fillStyle = OUT_COLOR; ctx.fillRect(x, y, w, lh * lines.length + p * 0.8);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; lines.forEach((t, i) => ctx.fillText(t, x + w / 2, y + p * 0.4 + fs * 0.98 + i * lh));
    };
    const one = `Output ${size} px · ${ratio}`, wOne = ctx.measureText(one).width + p * 2, hOne = fs * 1.25 + p * 0.8;
    const wStack = ctx.measureText(size).width + p * 2;
    if (barX >= wStack + edge) box(['Output', size, ratio], 0, 0);
    else if (barX >= hOne + edge) { ctx.translate(0, H); ctx.rotate(-Math.PI / 2); box([one], H - wOne, 0); }
    else if (barY >= hOne + edge) box([one], 0, 0);
    else box([one], W - wOne, H - hOne);
    ctx.restore();
  }

  function measureRich(ctx, parts, size) { let w = 0; parts.forEach(([t, wt]) => { setFont(ctx, size, wt); w += ctx.measureText(t).width; }); return w; }
  function strokeRect(ctx, r, lw) { ctx.strokeRect(r.x + lw / 2, r.y + lw / 2, Math.max(0, r.w - lw), Math.max(0, r.h - lw)); }
  function intersect(a, b) {
    const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
    return { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) };
  }

  function paintWatermark(ctx, wm, vis, raster, u) {
    if (!wm) return;
    if (wm.own) drawOutputWatermark(ctx, wm, wm.zone === 'output' ? raster : vis, u);
    else if (wm.enabled && (wm.text || wm.img)) drawWatermark(ctx, wm, vis, u);
  }
  /** Only the watermark of an output layout, on a transparent raster (overlay for grading / transcoding tools). */
  function drawWatermarkOnly(canvas, L) {
    canvas.width = L.W; canvas.height = L.H;
    const raster = { x: 0, y: 0, w: L.W, h: L.H }, st = L.style || {};
    paintWatermark(canvas.getContext('2d'), st.watermark, intersect(intersect(L.extraction, L.image), raster), raster, (L.H / 1080) * (st.uiScale || 1));
    return canvas;
  }
  /**
   * Watermark of one output. wm = { text (multi-line), img, position, x, y (% for 'custom'), size, opacity, color, angle (deg, counter-clockwise) }.
   * position: 'top|middle|bottom' + '-' + 'left|center|right', 'tile' (repeated) or 'custom'. The block never leaves the zone r.
   */
  function drawOutputWatermark(ctx, wm, r, u) {
    const img = wm.img && wm.img.complete && wm.img.naturalWidth ? wm.img : null;
    const lines = String(wm.text || '').split('\n').map((t) => t.trim()).filter(Boolean);
    if (!(r.w > 0 && r.h > 0) || (!img && !lines.length)) return;
    const a = -(+wm.angle || 0) * Math.PI / 180, cos = Math.abs(Math.cos(a)), sin = Math.abs(Math.sin(a));
    let fs = Math.max(0.05, +wm.size || 1) * r.h * 0.08;
    const measure = () => {
      if (img) return { w: fs * 2 * img.naturalWidth / img.naturalHeight, h: fs * 2 };
      setFont(ctx, fs, 700);
      return { w: Math.max(...lines.map((t) => ctx.measureText(t).width)), h: fs * 1.2 * lines.length };
    };
    ctx.save();
    let b = measure();
    const box = () => ({ w: b.w * cos + b.h * sin, h: b.w * sin + b.h * cos }); // bounding box once rotated
    const m = Math.min(40 * u, r.w * 0.05, r.h * 0.05), o = box();
    const k = Math.min(1, (r.w - 2 * m) / o.w, (r.h - 2 * m) / o.h);
    if (k < 1) { fs *= k; b = measure(); }
    const B = box();
    ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
    ctx.globalAlpha = Math.min(1, Math.max(0, wm.opacity != null ? +wm.opacity : 0.2));
    ctx.fillStyle = wm.color || '#000'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const draw = (cx, cy) => {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
      if (img) ctx.drawImage(img, -b.w / 2, -b.h / 2, b.w, b.h);
      else { setFont(ctx, fs, 700); lines.forEach((t, i) => ctx.fillText(t, 0, (i - (lines.length - 1) / 2) * fs * 1.2)); }
      ctx.restore();
    };
    const pos = wm.position || 'middle-center';
    if (pos === 'tile') {
      const sx = B.w + fs * 1.5, sy = B.h + fs * 1.5, nx = Math.ceil(r.w / sx / 2) + 1, ny = Math.ceil(r.h / sy / 2);
      for (let j = -ny; j <= ny; j++) for (let i = -nx; i <= nx; i++) draw(r.x + r.w / 2 + (i + (j % 2 ? 0.5 : 0)) * sx, r.y + r.h / 2 + j * sy);
    } else {
      const x0 = r.x + m + B.w / 2, x1 = r.x + r.w - m - B.w / 2, y0 = r.y + m + B.h / 2, y1 = r.y + r.h - m - B.h / 2;
      const lim = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
      const pct = (v) => (isFinite(+v) ? +v : 50) / 100;
      const cx = pos === 'custom' ? lim(r.x + r.w * pct(wm.x), x0, x1) : pos.endsWith('left') ? x0 : pos.endsWith('right') ? x1 : r.x + r.w / 2;
      const cy = pos === 'custom' ? lim(r.y + r.h * pct(wm.y), y0, y1) : pos.startsWith('top') ? y0 : pos.startsWith('bottom') ? y1 : r.y + r.h / 2;
      draw(cx, cy);
    }
    ctx.restore();
  }

  function drawWatermark(ctx, wm, r, u) {
    ctx.save();
    ctx.globalAlpha = wm.opacity != null ? wm.opacity : 0.15;
    const pos = wm.position || 'center';
    const size = (wm.size || 1) * r.h * 0.12;
    let x = r.x + r.w / 2, y = r.y + r.h / 2, align = 'center';
    const m = 40 * u;
    if (pos === 'bottom-right') { x = r.x + r.w - m; y = r.y + r.h - m - size * 0.2; align = 'right'; }
    if (pos === 'top-right') { x = r.x + r.w - m; y = r.y + m + size; align = 'right'; }
    if (pos === 'bottom-left') { x = r.x + m; y = r.y + r.h - m - size * 0.2; align = 'left'; }
    if (wm.img && wm.img.complete && wm.img.naturalWidth) {
      const ih = size * 2, iw = ih * wm.img.naturalWidth / wm.img.naturalHeight;
      const ix = align === 'center' ? x - iw / 2 : align === 'right' ? x - iw : x;
      const iy = pos === 'center' ? y - ih / 2 : pos.startsWith('top') ? y - size : y - ih;
      ctx.drawImage(wm.img, ix, iy, iw, ih);
    } else {
      ctx.fillStyle = wm.color || '#000'; setFont(ctx, size, 700); ctx.textAlign = align; ctx.textBaseline = pos === 'center' ? 'middle' : 'alphabetic';
      if (pos === 'center' && wm.diagonal) { ctx.translate(x, y); ctx.rotate(-Math.atan2(r.h, r.w)); ctx.fillText(wm.text, 0, 0); }
      else ctx.fillText(wm.text, x, y);
    }
    ctx.restore();
  }

  // ───────────────────────────────────────────────────────────── layouts from engine results
  /** Native (squeezed) camera frameleader layout. */
  function cameraLayout(fr) {
    const sq = fr.input.squeeze, W = fr.source.w, H = fr.source.h;
    const ctr = (w, h) => ({ x: (W * sq - w * sq) / 2, y: (H - h) / 2, w: w * sq, h });
    return {
      W, H, sq,
      image: { x: 0, y: 0, w: W * sq, h: H },
      frame: ctr(fr.frame.w, fr.frame.h),
      extraction: ctr(fr.extraction.w, fr.extraction.h),
      safe: ctr(W * fr.input.safety, H * fr.input.safety),
    };
  }
  /** Output (desqueezed) frameleader layout. */
  function outputLayout(o) {
    return { W: o.w, H: o.h, sq: 1, image: o.imageF, frame: o.frameF, extraction: o.extractionF, safe: o.safeF };
  }

  // ───────────────────────────────────────────────────────────── coverage SVG
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const MODE_COLORS = ['#333333', '#7b5cd6', '#d24b4b', '#2f86c9', '#2e9e6a', '#c98a1f'];
  const CIRCLE_FILLS = ['#d4d4d4', '#ababab', '#8a8a8a', '#6f6f6f', '#5a5a5a'];

  /**
   * opts = { title, sensor:{name,px,mm} (grey, Open Gate), mode:{name,px,mm} (red, selected resolution),
   *          frameline:{mmW, mmH, label} (black corners = framelines at the chosen extraction), lenses:[{name, circle, approx}], scaleMm }
   * Returns SVG string. Drawing units = mm * k.
   */
  function coverageSVG(opts) {
    const lenses = (opts.lenses || []).slice().sort((a, b) => b.circle - a.circle);
    const sensor = opts.sensor || opts.mode, mode = opts.mode || sensor;
    const maxMm = Math.max(opts.scaleMm || 0, ...lenses.map((l) => l.circle), sensor ? E.diag(sensor.mm[0], sensor.mm[1]) : 0, mode ? E.diag(mode.mm[0], mode.mm[1]) : 0, 10);
    const k = 20; // px per mm
    const S = maxMm * k * 1.12, cx = S / 2, cy = S / 2;
    const fsz = k * 0.62, f1 = (v) => v.toFixed(1);
    const out = [];
    out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f1(S)} ${f1(S)}" font-family='Helvetica Neue, Helvetica, Arial, sans-serif'>`);
    out.push(`<rect width="100%" height="100%" fill="#fff"/>`);
    lenses.forEach((l, i) => out.push(`<circle cx="${cx}" cy="${cy}" r="${f1(l.circle * k / 2)}" fill="${CIRCLE_FILLS[Math.min(i, CIRCLE_FILLS.length - 1)]}" stroke="#777" stroke-width="${k * 0.03}"/>`));
    const box = (m) => { const w = m.mm[0] * k, h = m.mm[1] * k; return { x: cx - w / 2, y: cy - h / 2, w, h }; };
    const same = sensor && mode && sensor.px[0] === mode.px[0] && sensor.px[1] === mode.px[1];
    const desc = (m) => `${m.mm[0].toFixed(2)} x ${m.mm[1].toFixed(2)} mm (diagonal : ${E.diag(m.mm[0], m.mm[1]).toFixed(2)} mm)`;
    // grey: full sensor at Open Gate
    if (sensor) {
      const r = box(sensor);
      out.push(`<rect x="${f1(r.x)}" y="${f1(r.y)}" width="${f1(r.w)}" height="${f1(r.h)}" fill="rgba(235,235,235,0.6)" stroke="#6b6b6b" stroke-width="${k * 0.07}"/>`);
      out.push(`<line x1="${f1(r.x)}" y1="${f1(r.y)}" x2="${f1(r.x + r.w)}" y2="${f1(r.y + r.h)}" stroke="#6b6b6b" stroke-width="${k * 0.04}" opacity="0.7"/>`);
      out.push(`<text x="${f1(r.x)}" y="${f1(r.y - fsz * 1.75)}" font-size="${fsz}" font-weight="700" fill="#000">${esc(sensor.name)} (${sensor.px[0]} x ${sensor.px[1]} px)${same ? ' — résolution choisie' : ''}</text>`);
      out.push(`<text x="${f1(r.x)}" y="${f1(r.y - fsz * 0.55)}" font-size="${fsz}" fill="#000">${desc(sensor)}</text>`);
    }
    // red: selected recording resolution
    if (mode) {
      const r = box(mode);
      out.push(`<rect x="${f1(r.x)}" y="${f1(r.y)}" width="${f1(r.w)}" height="${f1(r.h)}" fill="none" stroke="#d24b4b" stroke-width="${k * 0.09}"/>`);
      if (!same) {
        out.push(`<line x1="${f1(r.x)}" y1="${f1(r.y + r.h)}" x2="${f1(r.x + r.w)}" y2="${f1(r.y)}" stroke="#d24b4b" stroke-width="${k * 0.04}" opacity="0.7"/>`);
        out.push(`<text x="${f1(cx)}" y="${f1(r.y + fsz * 1.4)}" font-size="${fsz}" font-weight="700" text-anchor="middle" fill="#d24b4b">${esc(mode.name)} (${mode.px[0]} x ${mode.px[1]} px)</text>`);
        out.push(`<text x="${f1(cx)}" y="${f1(r.y + fsz * 2.6)}" font-size="${fsz}" text-anchor="middle" fill="#d24b4b">${desc(mode)}</text>`);
      }
    }
    // black corners: framelines at the chosen extraction
    (opts.extraFrames || []).forEach((f) => {
      const w = f.mmW * k, h = f.mmH * k;
      out.push(`<rect x="${f1(cx - w / 2)}" y="${f1(cy - h / 2)}" width="${f1(w)}" height="${f1(h)}" fill="none" stroke="${f.color || '#2f86c9'}" stroke-width="${k * 0.07}" ${f.dashed ? `stroke-dasharray="${k * 0.5} ${k * 0.3}"` : ''}/>`);
      out.push(`<text x="${f1(cx + w / 2 - k * 0.4)}" y="${f1(cy - h / 2 + fsz * 1.3)}" font-size="${fsz * 0.9}" font-weight="700" text-anchor="end" fill="${f.color || '#2f86c9'}">${esc(f.label || '')}</text>`);
    });
    if (opts.frameline) {
      const f = opts.frameline, w = f.mmW * k, h = f.mmH * k, x = cx - w / 2, y = cy - h / 2;
      const L = Math.min(w, h) * 0.09, sw = k * 0.14, o = sw / 2;
      [[x + o, y + o, 1, 1], [x + w - o, y + o, -1, 1], [x + o, y + h - o, 1, -1], [x + w - o, y + h - o, -1, -1]].forEach(([px, py, dx, dy]) =>
        out.push(`<path d="M${f1(px)} ${f1(py + dy * L)} L${f1(px)} ${f1(py)} L${f1(px + dx * L)} ${f1(py)}" fill="none" stroke="#000" stroke-width="${sw}" stroke-linecap="square"/>`));
      out.push(`<text x="${f1(cx)}" y="${f1(y + h - k * 0.5)}" font-size="${fsz * 0.95}" font-weight="700" text-anchor="middle" fill="#000">${esc(f.label || '')}</text>`);
    }
    // camera name watermark
    if (opts.title) {
      const parts = String(opts.title).split('\n');
      parts.forEach((p, i) => out.push(`<text x="${cx}" y="${(cy + (i - (parts.length - 1) / 2) * k * 2.6 + k * 0.9).toFixed(1)}" font-size="${k * 2.4}" font-weight="700" text-anchor="middle" fill="#bdbdbd" opacity="0.9">${esc(p)}</text>`));
    }
    // lens labels stacked at the bottom, innermost first, each in its ring band without overlapping
    let nextY = -Infinity;
    lenses.slice().reverse().forEach((l, i, arr) => {
      const r = l.circle * k / 2;
      const prev = i === 0 ? null : arr[i - 1].circle * k / 2;
      const band = prev == null ? cy + r - fsz * 2.6 : cy + (r + prev) / 2 - fsz * 0.6;
      const y = Math.max(band, nextY);
      const inside = y + fsz * 1.2 < cy + r;
      const dark = inside && i < arr.length - 1 ? '#fff' : '#555';
      out.push(`<text x="${cx}" y="${y.toFixed(1)}" font-size="${fsz}" font-weight="700" text-anchor="middle" fill="${dark}">${esc(l.name)}</text>`);
      out.push(`<text x="${cx}" y="${(y + fsz * 1.15).toFixed(1)}" font-size="${fsz}" font-weight="700" text-anchor="middle" fill="${dark}">Ø ${l.approx ? '~' : ''}${l.circle} mm</text>`);
      nextY = y + fsz * 2.7;
    });
    out.push('</svg>');
    return out.join('');
  }

  function svgToImage(svg) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
  }

  // ───────────────────────────────────────────────────────────── document pages (A4 landscape)
  const PAGE = { w: 2339, h: 1654 }; // A4 @ 200 dpi

  function pageHeader(ctx, doc, title, subtitle) {
    const m = 230;
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, PAGE.w, PAGE.h);
    ctx.fillStyle = '#000'; ctx.textBaseline = 'alphabetic';
    setFont(ctx, 34, 700); ctx.textAlign = 'left'; ctx.fillText(doc.project || 'Project', m, 260);
    setFont(ctx, 16, 400); ctx.fillText(doc.production || '', m, 296);
    setFont(ctx, 20, 700); ctx.textAlign = 'center'; ctx.fillText((title || '').toUpperCase(), PAGE.w / 2, 260);
    if (subtitle) { setFont(ctx, 16, 700); ctx.fillText(subtitle.toUpperCase(), PAGE.w / 2, 300); }
    ctx.textAlign = 'right'; setFont(ctx, 20, 700); ctx.fillText(doc.docTitle || 'Workflow Document', PAGE.w - m, 270);
    setFont(ctx, 16, 400); ctx.fillText([doc.date, doc.version].filter(Boolean).join(' '), PAGE.w - m, 298);
    ctx.textAlign = 'left';
    return m;
  }

  function pageNumber(ctx, n) { if (!n) return; setFont(ctx, 24, 400); ctx.fillStyle = '#000'; ctx.textAlign = 'right'; ctx.fillText(String(n), PAGE.w - 60, PAGE.h - 60); ctx.textAlign = 'left'; }

  function sectionTitle(ctx, x, y, w, text) {
    ctx.fillStyle = '#000'; setFont(ctx, 19, 700); ctx.fillText(String(text || '').toUpperCase(), x, y);
    ctx.fillRect(x, y + 12, w, 2.5);
  }

  /** rows: [[key, value, {bold}]] — values may contain \n (one sub-row each). Returns bottom y. */
  function table(ctx, x, y, w, rows, kw, opt) {
    opt = opt || {};
    const rh = opt.rowH || 37, fs = opt.fs || 15;
    const kcol = kw || w * 0.4;
    rows.forEach((r) => {
      const lines = String(r[1] == null ? '' : r[1]).split('\n');
      lines.forEach((ln, i) => {
        ctx.fillStyle = '#f1f1f1'; ctx.fillRect(x, y, w, rh - 3);
        ctx.fillStyle = '#111';
        if (i === 0) { setFont(ctx, fs, 700); ctx.fillText(r[0], x + 14, y + rh * 0.62); }
        setFont(ctx, fs, r[2] && r[2].bold ? 700 : 400); ctx.fillStyle = '#333';
        if (opt.centerValues) { ctx.textAlign = 'center'; ctx.fillText(ln, x + kcol + (w - kcol) / 2, y + rh * 0.62); ctx.textAlign = 'left'; }
        else ctx.fillText(ln, x + kcol, y + rh * 0.62);
        y += rh;
      });
    });
    return y;
  }

  function drawInto(ctx, srcCanvas, x, y, w, h) { ctx.drawImage(srcCanvas, x, y, w, h); }

  function fitBox(sw, sh, bw, bh) { const k = Math.min(bw / sw, bh / sh); return { w: sw * k, h: sh * k }; }

  /** Wrap text into lines of max width. */
  function wrap(ctx, text, maxW) {
    const out = [];
    String(text || '').split('\n').forEach((para) => {
      let line = '';
      para.split(' ').forEach((wd) => {
        const t = line ? line + ' ' + wd : wd;
        if (ctx.measureText(t).width > maxW && line) { out.push(line); line = wd; } else line = t;
      });
      out.push(line);
    });
    return out;
  }

  // ───────────────────────────────────────────────────────────── TIFF (uncompressed 8-bit RGB, or RGBA when the picture has transparency)
  function encodeTIFF(imageData) {
    const { width: w, height: h, data } = imageData;
    let alpha = false;
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) { alpha = true; break; }
    const spp = alpha ? 4 : 3;
    const n = alpha ? 12 : 11, ifdSize = 2 + n * 12 + 4, hdr = 8;
    const bpsOff = hdr + ifdSize, resOff = bpsOff + spp * 2, dataOff = resOff + 16;
    const len = dataOff + w * h * spp;
    const buf = new ArrayBuffer(len), dv = new DataView(buf), u8 = new Uint8Array(buf);
    u8[0] = 0x49; u8[1] = 0x49; dv.setUint16(2, 42, true); dv.setUint32(4, hdr, true);
    let p = hdr; dv.setUint16(p, n, true); p += 2;
    const tag = (id, type, count, val) => { dv.setUint16(p, id, true); dv.setUint16(p + 2, type, true); dv.setUint32(p + 4, count, true); if (type === 3 && count === 1) dv.setUint16(p + 8, val, true); else dv.setUint32(p + 8, val, true); p += 12; };
    tag(256, 4, 1, w); tag(257, 4, 1, h); tag(258, 3, spp, bpsOff); tag(259, 3, 1, 1); tag(262, 3, 1, 2);
    tag(273, 4, 1, dataOff); tag(277, 3, 1, spp); tag(278, 4, 1, h); tag(279, 4, 1, w * h * spp);
    tag(282, 5, 1, resOff); tag(283, 5, 1, resOff + 8);
    if (alpha) tag(338, 3, 1, 2); // ExtraSamples: unassociated (straight) alpha
    dv.setUint32(p, 0, true);
    for (let i = 0; i < spp; i++) dv.setUint16(bpsOff + i * 2, 8, true);
    dv.setUint32(resOff, 72, true); dv.setUint32(resOff + 4, 1, true); dv.setUint32(resOff + 8, 72, true); dv.setUint32(resOff + 12, 1, true);
    let o = dataOff;
    for (let i = 0; i < data.length; i += 4) { u8[o++] = data[i]; u8[o++] = data[i + 1]; u8[o++] = data[i + 2]; if (alpha) u8[o++] = data[i + 3]; }
    return u8;
  }


  // ───────────────────────────────────────────────────────────── output + what falls outside it
  /**
   * Draw an output leader inside a larger canvas that also shows the parts of the camera image /
   * framelines 100% that fall outside the output raster (e.g. hadj with safety < 100%).
   * opts = { title, notes:[...] }. Preview, document and "_VUE" export — the delivered leader stays drawLeader(),
   * which carries the same marks inside the raster (style.outputFrame).
   */
  function drawOverscan(canvas, L, scale, opts) {
    opts = opts || {}; scale = scale || 1;
    const W = L.W, H = L.H, u = H / 1080;
    const rects = [{ x: 0, y: 0, w: W, h: H }, L.image, L.frame];
    let x0 = Math.min(...rects.map((r) => r.x)), y0 = Math.min(...rects.map((r) => r.y));
    let x1 = Math.max(...rects.map((r) => r.x + r.w)), y1 = Math.max(...rects.map((r) => r.y + r.h));
    const pad = 70 * u; x0 -= pad * 0.4; x1 += pad * 0.4; y0 -= pad; y1 += pad;
    canvas.width = Math.max(1, Math.round((x1 - x0) * scale)); canvas.height = Math.max(1, Math.round((y1 - y0) * scale));
    const ctx = canvas.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, -x0 * scale, -y0 * scale);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    // camera image outside the output: hatched, dimmed
    hatch(ctx, L.image, u, '#9a9a9a', '#cfcfcf');
    const st = L.style || {};
    const lw = Math.max(1, (st.lineWidth || 2) * u);
    // the real leader, pasted at the output position
    const inner = document.createElement('canvas'); drawLeader(inner, L, scale);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(inner, Math.round(-x0 * scale), Math.round(-y0 * scale)); ctx.restore();
    // outlines outside the raster only: inside it, the picture stays exactly the delivered file
    ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.rect(0, 0, W, H); ctx.clip('evenodd');
    ctx.lineWidth = lw;
    if (st.overscanFrame) { ctx.save(); ctx.setLineDash([14 * u, 10 * u]); ctx.strokeStyle = st.frameColor || '#8a6fd1'; strokeRect(ctx, L.frame, lw); ctx.restore(); }
    ctx.save(); ctx.strokeStyle = st.extractionColor || '#d24b4b'; strokeRect(ctx, L.extraction, lw); ctx.restore();
    ctx.save(); ctx.strokeStyle = '#6b6b6b'; strokeRect(ctx, L.image, lw); ctx.restore();
    ctx.restore();
    // labels in the margins
    const fs = 22 * u; setFont(ctx, fs, 700); ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = OUT_COLOR; ctx.fillText(opts.title || `OUTPUT ${W} x ${H} px`, 0, Math.min(0, L.image.y, L.frame.y) - fs * 0.6);
    setFont(ctx, fs * 0.85, 500); ctx.fillStyle = '#333333';
    (opts.notes || []).forEach((t, i) => ctx.fillText(t, 0, Math.max(H, L.image.y + L.image.h, L.frame.y + L.frame.h) + fs * (1.3 + i * 1.2)));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return canvas;
  }

  root.FramingRender = {
    drawLeader, drawOverscan, drawWatermarkOnly, cameraLayout, outputLayout, coverageSVG, svgToImage, encodeTIFF,
    PAGE, pageHeader, pageNumber, sectionTitle, table, drawInto, fitBox, wrap, setFont,
  };
})(window);
