(function () {
  "use strict";
  var D = window.WORLD, O = window.ODP, f = O.fmt, $ = O.$, htmlEl = O.htmlEl;
  var PROJ = D.meta.projection_from;
  var SLOTS = ["--s1", "--s2", "--s3", "--s4"];
  var MAX_COMPARE = 4, TOP_N = 25;

  var byIso = {};
  D.countries.forEach(function (c) { byIso[c.iso] = c; });
  var years = [];
  for (var y = D.meta.first_year; y <= D.meta.last_year; y++) years.push(y);
  // Default year: the last year before IMF projections start.
  var ui = { year: PROJ - 1, metric: "pct", compare: ["USA", "JPN", "CHN", "DEU"].filter(function (i) { return byIso[i]; }), search: "" };
  var slotOf = {};
  ui.compare.forEach(function (iso, i) { slotOf[iso] = SLOTS[i]; });

  function pctOf(c, yr) { var v = c.debt[yr]; return v == null ? null : v; }
  function usdOf(c, yr) { var p = c.debt[yr], g = c.gdp[yr]; return p == null || g == null ? null : p / 100 * g * 1e9; }
  function valueOf(c, yr) { return ui.metric === "pct" ? pctOf(c, yr) : usdOf(c, yr); }
  function fmtVal(v) { return ui.metric === "pct" ? f.pct(v) : f.money(v); }

  function rowsForYear() {
    return D.countries.filter(function (c) { return valueOf(c, ui.year) != null; })
      .sort(function (a, b) { return valueOf(b, ui.year) - valueOf(a, ui.year); });
  }
  function median(arr) {
    var s = arr.slice().sort(function (a, b) { return a - b; }), n = s.length;
    return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null;
  }

  // ---------- filters ----------
  function buildFilters() {
    var sel = $("year");
    years.slice().reverse().forEach(function (yr) {
      var o = htmlEl("option", null, String(yr) + (yr >= PROJ ? " (projection)" : "")); o.value = yr; sel.appendChild(o);
    });
    sel.value = ui.year;
    sel.addEventListener("change", function () { ui.year = +sel.value; renderAll(); });
    document.querySelectorAll("[data-metric]").forEach(function (b) {
      b.addEventListener("click", function () {
        ui.metric = b.getAttribute("data-metric");
        document.querySelectorAll("[data-metric]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
        renderAll();
      });
    });
    $("add-country").addEventListener("change", function (e) { if (e.target.value) toggleCompare(e.target.value); e.target.value = ""; });
    $("search").addEventListener("input", function (e) { ui.search = e.target.value.trim().toLowerCase(); renderAllTable(); });
  }
  function toggleCompare(iso) {
    var i = ui.compare.indexOf(iso);
    if (i >= 0) { ui.compare.splice(i, 1); delete slotOf[iso]; }
    else {
      if (ui.compare.length >= MAX_COMPARE) { var dropped = ui.compare.shift(); delete slotOf[dropped]; }
      var used = ui.compare.map(function (x) { return slotOf[x]; });
      slotOf[iso] = SLOTS.filter(function (s) { return used.indexOf(s) < 0; })[0];
      ui.compare.push(iso);
    }
    renderAll();
  }
  function renderChips() {
    var chips = $("chips");
    chips.replaceChildren();
    ui.compare.forEach(function (iso) {
      var c = htmlEl("span", "chip");
      var k = htmlEl("i", "key"); k.style.background = O.cssVar(slotOf[iso]); c.appendChild(k);
      c.appendChild(htmlEl("span", null, byIso[iso].name));
      var b = htmlEl("button", null, "×"); b.type = "button"; b.setAttribute("aria-label", "Remove " + byIso[iso].name);
      b.addEventListener("click", function () { toggleCompare(iso); });
      c.appendChild(b); chips.appendChild(c);
    });
    var add = $("add-country");
    add.replaceChildren();
    var first = htmlEl("option", null, ui.compare.length >= MAX_COMPARE ? "Replace oldest…" : "Add a country…"); first.value = ""; add.appendChild(first);
    D.countries.forEach(function (c) {
      if (ui.compare.indexOf(c.iso) >= 0) return;
      var o = htmlEl("option", null, c.name); o.value = c.iso; add.appendChild(o);
    });
    var kind = $("year-kind");
    kind.textContent = ui.year >= PROJ ? "IMF projection" : "Reported or estimated";
    kind.className = "badge " + (ui.year >= PROJ ? "proto" : "live");
  }

  // ---------- tiles ----------
  function renderTiles() {
    var rows = D.countries.filter(function (c) { return pctOf(c, ui.year) != null; })
      .sort(function (a, b) { return pctOf(b, ui.year) - pctOf(a, ui.year); });
    var us = byIso.USA, usRank = rows.indexOf(us) + 1;
    var over100 = rows.filter(function (c) { return pctOf(c, ui.year) > 100; }).length;
    O.tiles($("tiles"), [
      { label: "United States", value: f.pct(pctOf(us, ui.year), 0), sub: usRank ? "Rank " + usRank + " of " + rows.length + " by debt to GDP" : "No data" },
      { label: "Median country", value: f.pct(median(rows.map(function (c) { return pctOf(c, ui.year); })), 0), sub: rows.length + " countries, " + ui.year },
      { label: "Highest", value: rows.length ? f.pct(pctOf(rows[0], ui.year), 0) : "n/a", sub: rows.length ? rows[0].name : "" },
      { label: "Countries above 100%", value: String(over100), sub: "Debt larger than a year of GDP" }
    ]);
  }

  // ---------- ranking ----------
  function renderRanking() {
    var rows = rowsForYear();
    var top = rows.slice(0, TOP_N);
    ui.compare.forEach(function (iso) { if (top.indexOf(byIso[iso]) < 0 && rows.indexOf(byIso[iso]) >= 0) top.push(byIso[iso]); });
    $("rank-title").textContent = ui.metric === "pct" ? "Highest government debt to GDP" : "Largest government debt in U.S. dollars";
    $("rank-sub").textContent = "Top " + TOP_N + " of " + rows.length + " countries, " + ui.year +
      (ui.year >= PROJ ? " (IMF projection)" : "") + ". Compared countries outside the top " + TOP_N + " are added at the bottom.";
    O.hbar($("rank-chart"), top.map(function (c) {
      var rank = rows.indexOf(c) + 1, cmp = ui.compare.indexOf(c.iso) >= 0;
      return { label: (rank > TOP_N ? rank + ". " : "") + c.name, value: valueOf(c, ui.year), iso: c.iso,
        color: cmp ? slotOf[c.iso] : "--neutral-bar", emphasis: cmp,
        tipTitle: c.name + " · " + ui.year,
        tipRows: [{ value: f.pct(pctOf(c, ui.year)), label: "of GDP" }, { value: f.money(usdOf(c, ui.year)), label: "debt in US$" },
          { value: "#" + rank, label: "of " + rows.length }],
        tipNote: "Click to " + (cmp ? "remove from" : "add to") + " the comparison." };
    }), { format: fmtVal, axisFormat: ui.metric === "pct" ? function (v) { return v + "%"; } : function (v) { return v ? "$" + (v / 1e12).toFixed(0) + "T" : "0"; },
      onClick: function (r) { toggleCompare(r.iso); }, labelW: 150,
      ariaLabel: "Countries ranked by government debt, " + ui.year + ". Full list in the table." });
  }

  // ---------- trend ----------
  function renderTrend() {
    var series = ui.compare.map(function (iso) {
      var c = byIso[iso];
      return { label: c.name, color: slotOf[iso], projectFrom: PROJ - 1,
        points: years.filter(function (yr) { return c.debt[yr] != null; }).map(function (yr) { return [yr, c.debt[yr]]; }) };
    }).filter(function (s) { return s.points.length; });
    $("trend-sub").textContent = "General government gross debt as a share of GDP, " + years[0] + "–" + O.last(years) +
      ". Dashed lines and the shaded area are IMF projections from " + PROJ + ".";
    O.legend($("trend-legend"), series.map(function (s) { return { label: s.label, color: s.color }; })
      .concat([{ label: "Projection", color: "--muted", dashed: true }]));
    if (!series.length) { $("trend-chart").replaceChildren(htmlEl("p", "empty", "Add a country to compare.")); return; }
    O.line($("trend-chart"), series, {
      yFormat: function (v) { return f.pct(v); }, axisFormat: function (v) { return v + "%"; },
      projectFrom: PROJ, projectLabel: "IMF projection", height: 300,
      ariaLabel: "Debt to GDP over time for the compared countries."
    });
    O.table($("trend-table"), [{ label: "Year" }].concat(series.map(function (s) { return { label: s.label, num: 1 }; })),
      years.slice().reverse().map(function (yr) {
        return [String(yr) + (yr >= PROJ ? " (proj.)" : "")].concat(ui.compare.map(function (iso) { return f.pct(byIso[iso].debt[yr]); }));
      }));
  }

  function renderAllTable() {
    var rows = D.countries.filter(function (c) { return !ui.search || c.name.toLowerCase().indexOf(ui.search) >= 0; });
    var ranked = rowsForYear();
    var tenAgo = ui.year - 10;
    O.table($("all-table"),
      [{ label: "Country" }, { label: "Debt to GDP", num: 1 }, { label: "Debt (US$)", num: 1 }, { label: "GDP (US$)", num: 1 }, { label: "Change vs " + tenAgo, num: 1 }, { label: "Rank", num: 1 }],
      rows.map(function (c) {
        var p = pctOf(c, ui.year), u = usdOf(c, ui.year), g = c.gdp[ui.year], old = c.debt[tenAgo];
        var rank = ranked.indexOf(c) + 1;
        return [c.name, { t: f.pct(p), v: p }, { t: f.money(u), v: u }, { t: g == null ? "n/a" : f.money(g * 1e9), v: g },
          { t: p != null && old != null ? (p - old > 0 ? "+" : "−") + Math.abs(p - old).toFixed(1) + " pts" : "n/a", v: p != null && old != null ? p - old : null },
          { t: rank ? String(rank) : "", v: rank || null }];
      }),
      { sortable: true, sortCol: 1, sortDir: -1, rowClass: function (i) { return ui.compare.indexOf(rows[i].iso) >= 0 ? "hl" : null; } });
  }

  function renderAll() { renderChips(); renderTiles(); renderRanking(); renderTrend(); renderAllTable(); }
  function renderCharts() { renderRanking(); renderTrend(); }

  $("fetched").textContent = "Data fetched " + D.meta.fetched + ".";
  buildFilters();
  renderAll();
  O.onResize(document.querySelector(".page"), renderCharts);
})();
