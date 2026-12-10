/* Our Debt Problem - shared chart and UI helpers.
   Plain JavaScript, no dependencies. Charts are SVG drawn from the data and
   follow one set of mark specs: thin bars with a 4px rounded data end and a
   square baseline end, 2px lines, recessive grid, hover tooltip on every mark,
   and a table view next to every chart. */
(function () {
  "use strict";
  var SVG = "http://www.w3.org/2000/svg";

  function $(id) { return document.getElementById(id); }
  function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
  function svgEl(tag, attrs, parent) {
    var el = document.createElementNS(SVG, tag);
    for (var k in attrs) el.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(el);
    return el;
  }
  function htmlEl(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }
  function niceStep(max, target) {
    if (!(max > 0)) return 1;
    var raw = max / target, mag = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / mag;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
  }
  function barPath(x0, x1, y, h, r) {
    var w = Math.abs(x1 - x0);
    r = Math.min(r, w, h / 2);
    if (w < 0.5) return "M" + x0 + "," + y + "h0.5v" + h + "h-0.5Z";
    if (x1 >= x0) {
      return "M" + x0 + "," + y + "H" + (x1 - r) + "Q" + x1 + "," + y + " " + x1 + "," + (y + r) +
        "V" + (y + h - r) + "Q" + x1 + "," + (y + h) + " " + (x1 - r) + "," + (y + h) + "H" + x0 + "Z";
    }
    return "M" + x0 + "," + y + "H" + (x1 + r) + "Q" + x1 + "," + y + " " + x1 + "," + (y + r) +
      "V" + (y + h - r) + "Q" + x1 + "," + (y + h) + " " + (x1 + r) + "," + (y + h) + "H" + x0 + "Z";
  }

  // ---------- formatting ----------
  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var fmt = {
    // Compact dollars: $40.79T, $1.05T, $563.9B, $12.4M
    money: function (v, d) {
      if (v == null || isNaN(v)) return "n/a";
      var a = Math.abs(v), s = v < 0 ? "−$" : "$";
      if (a >= 1e12) return s + (a / 1e12).toFixed(d == null ? 2 : d) + "T";
      if (a >= 1e9) return s + (a / 1e9).toFixed(d == null ? 1 : d) + "B";
      if (a >= 1e6) return s + (a / 1e6).toFixed(d == null ? 1 : d) + "M";
      return s + Math.round(a).toLocaleString("en-US");
    },
    usd: function (v) { return v == null || isNaN(v) ? "n/a" : (v < 0 ? "−$" : "$") + Math.round(Math.abs(v)).toLocaleString("en-US"); },
    full: function (v) { return "$" + Math.round(v).toLocaleString("en-US"); },
    pct: function (v, d) { return v == null || isNaN(v) ? "n/a" : v.toFixed(d == null ? 1 : d) + "%"; },
    signedPct: function (v, d) { return v == null || isNaN(v) ? "n/a" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d == null ? 1 : d) + "%"; },
    num: function (v, d) { return v == null ? "n/a" : v.toLocaleString("en-US", { maximumFractionDigits: d == null ? 0 : d, minimumFractionDigits: d == null ? 0 : d }); },
    date: function (iso) { var p = iso.split("-"); return MONTHS[+p[1] - 1] + " " + (+p[2]) + ", " + p[0]; },
    month: function (iso) { var p = iso.split("-"); return MONTHS[+p[1] - 1] + " " + p[0]; },
    quarter: function (iso) { var p = iso.split("-"); return "Q" + (Math.floor((+p[1] - 1) / 3) + 1) + " " + p[0]; }
  };

  // ---------- tooltip ----------
  var tip;
  function tipEl() {
    if (!tip) {
      tip = htmlEl("div", "tip"); tip.setAttribute("role", "tooltip"); tip.hidden = true;
      document.body.appendChild(tip);
    }
    return tip;
  }
  function showTip(evt, title, rows, note) {
    var t = tipEl();
    t.replaceChildren(htmlEl("div", "tip-title", title));
    (rows || []).forEach(function (r) {
      var row = htmlEl("div", "tip-row");
      if (r.color) { var k = htmlEl("i", "key"); k.style.background = r.color; row.appendChild(k); }
      row.appendChild(htmlEl("strong", null, r.value));
      if (r.label) row.appendChild(htmlEl("span", "lab", r.label));
      t.appendChild(row);
    });
    if (note) t.appendChild(htmlEl("div", "tip-note", note));
    t.hidden = false;
    moveTip(evt);
  }
  function moveTip(evt) {
    var t = tipEl(), x, y;
    if (evt && evt.clientX != null && evt.type && evt.type.indexOf("pointer") === 0) { x = evt.clientX; y = evt.clientY; }
    else {
      var b = evt && evt.target && evt.target.getBoundingClientRect ? evt.target.getBoundingClientRect() : { left: 0, top: 0, width: 0 };
      x = b.left + b.width / 2; y = b.top;
    }
    var w = t.offsetWidth, h = t.offsetHeight;
    var left = x + 14, top = y + 14;
    if (left + w > window.innerWidth - 8) left = x - w - 14;
    if (top + h > window.innerHeight - 8) top = y - h - 14;
    t.style.left = Math.max(8, left) + "px";
    t.style.top = Math.max(8, top) + "px";
  }
  function hideTip() { if (tip) tip.hidden = true; }

  // ---------- table ----------
  // headers: [{label, num}], rows: arrays of cells; a cell is a string or {t: text, v: sort value}.
  // opts.sortable: click headers to sort; opts.rowClass(rowIndex) -> class name.
  function table(container, headers, rows, opts) {
    opts = opts || {};
    var state = { col: opts.sortCol == null ? -1 : opts.sortCol, dir: opts.sortDir || -1 };
    function cellText(c) { return c != null && typeof c === "object" ? c.t : c; }
    function cellVal(c) { return c != null && typeof c === "object" ? c.v : c; }
    function draw() {
      var order = rows.map(function (r, i) { return i; });
      if (state.col >= 0) {
        order.sort(function (a, b) {
          var x = cellVal(rows[a][state.col]), y = cellVal(rows[b][state.col]);
          if (x == null) return 1; if (y == null) return -1;
          return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * state.dir;
        });
      }
      var t = htmlEl("table"), thead = htmlEl("thead"), tr = htmlEl("tr");
      headers.forEach(function (h, i) {
        var th = htmlEl("th", h.num ? "num" : null);
        if (opts.sortable) {
          var b = htmlEl("button", null, h.label + (state.col === i ? (state.dir > 0 ? " ▲" : " ▼") : ""));
          b.type = "button";
          th.setAttribute("aria-sort", state.col === i ? (state.dir > 0 ? "ascending" : "descending") : "none");
          b.addEventListener("click", function () {
            if (state.col === i) state.dir = -state.dir; else { state.col = i; state.dir = h.num ? -1 : 1; }
            draw();
          });
          th.appendChild(b);
        } else th.textContent = h.label;
        tr.appendChild(th);
      });
      thead.appendChild(tr); t.appendChild(thead);
      var tb = htmlEl("tbody");
      order.forEach(function (i) {
        var row = htmlEl("tr", opts.rowClass ? opts.rowClass(i) : null);
        rows[i].forEach(function (c, j) { row.appendChild(htmlEl("td", headers[j].num ? "num" : null, cellText(c))); });
        tb.appendChild(row);
      });
      t.appendChild(tb);
      container.replaceChildren(t);
    }
    draw();
  }

  // ---------- tiles ----------
  function tiles(host, list) {
    host.replaceChildren();
    list.forEach(function (t) {
      var d = htmlEl("div", "tile");
      d.appendChild(htmlEl("div", "tile-label", t.label));
      d.appendChild(htmlEl("div", "tile-value" + (t.cls ? " " + t.cls : ""), t.value));
      if (t.sub) d.appendChild(htmlEl("div", "tile-sub", t.sub));
      host.appendChild(d);
    });
  }

  // ---------- horizontal ranked bars ----------
  // rows: [{label, value, color (css var name), emphasis, tipTitle, tipRows, tipNote}]
  function hbar(host, rows, opts) {
    opts = opts || {};
    var format = opts.format || function (v) { return String(v); };
    var axisFormat = opts.axisFormat || format;
    var W = Math.max(300, host.clientWidth);
    var labelW = opts.labelW || Math.min(190, Math.round(W * 0.34)), valueW = opts.valueW || 78;
    var rowH = opts.rowH || 22, barH = opts.barH || 12, top = 22;
    var H = top + rows.length * rowH + 6;
    var plotW = W - labelW - valueW;
    var max = Math.max.apply(null, rows.map(function (r) { return r.value; }).concat([0]));
    var step = niceStep(max, Math.max(2, Math.min(4, Math.floor(plotW / 70)))), xMax = Math.ceil(max / step) * step || 1;
    var x = function (v) { return labelW + (Math.max(0, v) / xMax) * plotW; };
    var svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": opts.ariaLabel || "Bar chart. Values in the table." });
    for (var t = 0; t <= xMax + 1e-9; t += step) {
      svgEl("line", { x1: x(t), x2: x(t), y1: top - 4, y2: H - 4, stroke: cssVar(t === 0 ? "--axis" : "--grid"), "stroke-width": 1 }, svg);
      var tl = svgEl("text", { x: x(t), y: 12, "text-anchor": "middle", "font-size": 11, fill: cssVar("--muted") }, svg);
      tl.textContent = axisFormat(t);
    }
    rows.forEach(function (r, i) {
      var y = top + i * rowH;
      var g = svgEl("g", { class: "row-hit", tabindex: 0, "aria-label": r.label + ", " + format(r.value) }, svg);
      svgEl("rect", { class: "hit", x: 0, y: y, width: W, height: rowH, fill: "transparent" }, g);
      var name = svgEl("text", { x: labelW - 8, y: y + rowH / 2 + 4, "text-anchor": "end", "font-size": 12,
        fill: cssVar(r.emphasis ? "--ink" : "--ink-2"), "font-weight": r.emphasis ? 600 : 400 }, g);
      var lab = r.label;
      // Trim long labels to fit the label column.
      var maxChars = Math.floor(labelW / 6.6);
      name.textContent = lab.length > maxChars ? lab.slice(0, maxChars - 1) + "…" : lab;
      var bar = svgEl("path", { class: "bar", d: barPath(x(0), x(r.value), y + (rowH - barH) / 2, barH, 4),
        fill: cssVar(r.color || "--s1") }, g);
      var val = svgEl("text", { x: x(r.value) + 6, y: y + rowH / 2 + 4, "font-size": 12, fill: cssVar("--ink-2") }, g);
      val.textContent = format(r.value);
      function enter(evt) {
        bar.style.opacity = 0.75;
        showTip(evt, r.tipTitle || r.label, r.tipRows || [{ value: format(r.value) }], r.tipNote);
      }
      g.addEventListener("pointerenter", enter);
      g.addEventListener("pointermove", moveTip);
      g.addEventListener("focus", enter);
      g.addEventListener("pointerleave", function () { bar.style.opacity = 1; hideTip(); });
      g.addEventListener("blur", function () { bar.style.opacity = 1; hideTip(); });
      if (opts.onClick) {
        g.style.cursor = "pointer";
        g.addEventListener("click", function () { hideTip(); opts.onClick(r); });
        g.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); opts.onClick(r); } });
      }
    });
    host.replaceChildren(svg);
  }

  // ---------- line chart ----------
  // series: [{label, color (css var), points: [[x, y]], projectFrom: x (dashed from here)}]
  // opts: {xIsDate, yFormat, xFormat, tipX(x), height, ariaLabel, yMin, endLabels, band: x}
  function line(host, series, opts) {
    opts = opts || {};
    var toX = opts.xIsDate ? function (d) { return Date.parse(d); } : function (v) { return v; };
    var W = Math.max(300, host.clientWidth), H = opts.height || 280;
    var endLabels = opts.endLabels !== false && W >= 560 && series.length > 1;
    var m = { l: opts.left || 52, r: endLabels ? 118 : 18, t: 16, b: 26 };
    var pw = W - m.l - m.r, ph = H - m.t - m.b;
    var xs = {}, xmin = Infinity, xmax = -Infinity, ymax = -Infinity, ymin = Infinity;
    series.forEach(function (s) {
      s.points.forEach(function (p) {
        var xv = toX(p[0]); xs[xv] = p[0];
        xmin = Math.min(xmin, xv); xmax = Math.max(xmax, xv);
        ymax = Math.max(ymax, p[1]); ymin = Math.min(ymin, p[1]);
      });
    });
    var xKeys = Object.keys(xs).map(Number).sort(function (a, b) { return a - b; });
    var lo = opts.yMin != null ? Math.min(opts.yMin, ymin) : Math.min(0, ymin);
    var step = niceStep(ymax - lo, 4), yMax = Math.ceil(ymax / step) * step, yMin = Math.floor(lo / step) * step;
    var xp = function (xv) { return m.l + (xmax === xmin ? 0 : (xv - xmin) / (xmax - xmin)) * pw; };
    var yp = function (v) { return m.t + ph - ((v - yMin) / (yMax - yMin || 1)) * ph; };
    var yFormat = opts.yFormat || String;
    var svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": opts.ariaLabel || "Line chart. Values in the table." });
    for (var t = yMin; t <= yMax + 1e-9; t += step) {
      svgEl("line", { x1: m.l, x2: m.l + pw, y1: yp(t), y2: yp(t), stroke: cssVar(Math.abs(t) < 1e-9 ? "--axis" : "--grid"), "stroke-width": 1 }, svg);
      var tl = svgEl("text", { x: m.l - 6, y: yp(t) + 4, "text-anchor": "end", "font-size": 11, fill: cssVar("--muted") }, svg);
      tl.textContent = (opts.axisFormat || yFormat)(t);
    }
    // x ticks: about one per 90px
    var ticks = opts.xTicks ? opts.xTicks(xmin, xmax, Math.max(2, Math.floor(pw / 90))) : null;
    if (!ticks) {
      ticks = [];
      var n = Math.max(2, Math.floor(pw / 90));
      if (opts.xIsDate) {
        var y0 = new Date(xmin).getUTCFullYear(), y1 = new Date(xmax).getUTCFullYear();
        var ys = niceStep(Math.max(1, y1 - y0), n); ys = Math.max(1, Math.round(ys));
        for (var yy = Math.ceil(y0 / ys) * ys; yy <= y1; yy += ys) ticks.push([Date.UTC(yy, 0, 1), String(yy)]);
      } else {
        var s2 = Math.max(1, Math.round(niceStep(xmax - xmin, n)));
        for (var xv = Math.ceil(xmin / s2) * s2; xv <= xmax; xv += s2) ticks.push([xv, String(xv)]);
      }
    }
    ticks.forEach(function (tk) {
      if (tk[0] < xmin || tk[0] > xmax) return;
      var tx = svgEl("text", { x: xp(tk[0]), y: H - 8, "text-anchor": "middle", "font-size": 11, fill: cssVar("--muted") }, svg);
      tx.textContent = tk[1];
    });
    if (opts.projectFrom != null) {
      var px = xp(toX(opts.projectFrom));
      svgEl("rect", { x: px, y: m.t, width: Math.max(0, m.l + pw - px), height: ph, fill: cssVar("--band") }, svg);
      var pl = svgEl("text", { x: px + 6, y: m.t + 12, "font-size": 11, fill: cssVar("--ink-2") }, svg);
      pl.textContent = opts.projectLabel || "Projection";
    }
    var ends = [];
    series.forEach(function (s) {
      var color = cssVar(s.color || "--s1");
      var solid = "", dashed = "", pf = s.projectFrom != null ? toX(s.projectFrom) : Infinity, last = null;
      s.points.forEach(function (p, i) {
        var X = xp(toX(p[0])), Y = yp(p[1]);
        if (toX(p[0]) <= pf) solid += (solid ? "L" : "M") + X + "," + Y;
        if (toX(p[0]) >= pf) dashed += (dashed ? "L" : "M") + X + "," + Y;
        last = [X, Y];
      });
      if (solid) svgEl("path", { d: solid, fill: "none", stroke: color, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);
      if (dashed) svgEl("path", { d: dashed, fill: "none", stroke: color, "stroke-width": 2, "stroke-dasharray": "4 4", "stroke-linecap": "round" }, svg);
      if (last) {
        svgEl("circle", { cx: last[0], cy: last[1], r: 4, fill: color, stroke: cssVar("--surface"), "stroke-width": 2 }, svg);
        ends.push({ s: s, y: last[1], x: last[0] });
      }
    });
    if (endLabels) {
      ends.sort(function (a, b) { return a.y - b.y; });
      for (var i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 13) ends[i].y = ends[i - 1].y + 13;
      ends.forEach(function (e) {
        var lt = svgEl("text", { x: m.l + pw + 9, y: e.y + 4, "font-size": 12, fill: cssVar("--ink-2") }, svg);
        lt.textContent = e.s.label.length > 16 ? e.s.label.slice(0, 15) + "…" : e.s.label;
      });
    }
    // crosshair + tooltip
    var cross = svgEl("line", { y1: m.t, y2: m.t + ph, stroke: cssVar("--muted"), "stroke-width": 1, visibility: "hidden" }, svg);
    var overlay = svgEl("rect", { x: m.l, y: m.t, width: pw, height: ph, fill: "transparent", tabindex: 0,
      "aria-label": (opts.ariaLabel || "Chart") + " Use left and right arrow keys to read values." }, svg);
    var lookup = series.map(function (s) {
      var mp = {}; s.points.forEach(function (p) { mp[toX(p[0])] = p[1]; }); return mp;
    });
    var cur = xKeys.length - 1;
    function showAt(i, evt) {
      cur = Math.max(0, Math.min(xKeys.length - 1, i));
      var xv = xKeys[cur];
      cross.setAttribute("x1", xp(xv)); cross.setAttribute("x2", xp(xv)); cross.setAttribute("visibility", "visible");
      var rows = [];
      series.forEach(function (s, k) {
        var v = lookup[k][xv];
        if (v != null) rows.push({ color: cssVar(s.color || "--s1"), value: yFormat(v), label: series.length > 1 ? s.label : (s.unit || ""), v: v });
      });
      rows.sort(function (a, b) { return b.v - a.v; });
      var title = opts.tipX ? opts.tipX(xs[xv]) : String(xs[xv]);
      var note = opts.projectFrom != null && xv >= toX(opts.projectFrom) ? (opts.projectLabel || "Projection") : (opts.tipNote ? opts.tipNote(xs[xv]) : "");
      showTip(evt, title, rows, note);
    }
    function nearest(px) {
      var target = xmin + ((px - m.l) / pw) * (xmax - xmin), best = 0, bd = Infinity;
      xKeys.forEach(function (k, i) { var d = Math.abs(k - target); if (d < bd) { bd = d; best = i; } });
      return best;
    }
    overlay.addEventListener("pointermove", function (evt) {
      var b = svg.getBoundingClientRect(), scale = W / b.width;
      showAt(nearest((evt.clientX - b.left) * scale), evt);
    });
    overlay.addEventListener("pointerleave", function () { cross.setAttribute("visibility", "hidden"); hideTip(); });
    overlay.addEventListener("focus", function (evt) { showAt(cur, evt); });
    overlay.addEventListener("blur", function () { cross.setAttribute("visibility", "hidden"); hideTip(); });
    overlay.addEventListener("keydown", function (e) {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault(); showAt(cur + (e.key === "ArrowRight" ? 1 : -1), { target: overlay, type: "key" });
      }
    });
    host.replaceChildren(svg);
  }

  // ---------- legend ----------
  function legend(host, items) {
    host.replaceChildren();
    items.forEach(function (it) {
      var sp = htmlEl("span"), k = htmlEl("i", it.swatch ? "swatch" : "key" + (it.dashed ? " dashed" : ""));
      if (it.dashed) k.style.color = cssVar(it.color); else k.style.background = cssVar(it.color);
      sp.appendChild(k); sp.appendChild(document.createTextNode(it.label)); host.appendChild(sp);
    });
  }

  // ---------- redraw on resize / theme change ----------
  function onResize(target, fn) {
    var pending = 0, lastW = 0;
    function schedule() {
      if (pending) return;
      pending = requestAnimationFrame(function () { pending = 0; fn(); });
    }
    if (window.ResizeObserver && target) {
      new ResizeObserver(function (entries) {
        var w = Math.round(entries[0].contentRect.width);
        if (w !== lastW) { lastW = w; schedule(); }
      }).observe(target);
    }
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", schedule);
    new MutationObserver(schedule).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
  }

  function last(arr) { return arr[arr.length - 1]; }
  // Value of a [[date, v]] series on or before a date.
  function asOf(series, iso) {
    var v = null;
    for (var i = 0; i < series.length && series[i][0] <= iso; i++) v = series[i];
    return v;
  }

  window.ODP = {
    $: $, cssVar: cssVar, svgEl: svgEl, htmlEl: htmlEl, niceStep: niceStep, barPath: barPath,
    fmt: fmt, showTip: showTip, moveTip: moveTip, hideTip: hideTip,
    table: table, tiles: tiles, hbar: hbar, line: line, legend: legend, onResize: onResize,
    last: last, asOf: asOf
  };
})();
