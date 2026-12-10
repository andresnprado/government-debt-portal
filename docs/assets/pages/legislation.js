(function () {
  "use strict";
  var D = window.ISSUANCE, O = window.ODP, f = O.fmt, $ = O.$, htmlEl = O.htmlEl;
  var A = D.auctions;
  var first = A.reduce(function (m, a) { return a.date < m ? a.date : m; }, A[0].date);
  var lastD = A.reduce(function (m, a) { return a.date > m ? a.date : m; }, A[0].date);
  var ui = { type: "" };

  function kind(a) { return a.type === "Bill" && a.cmb ? "Cash management bill" : a.type; }

  var total = A.reduce(function (s, a) { return s + a.accepted; }, 0);
  var byType = {};
  A.forEach(function (a) {
    var k = kind(a), t = byType[k] || (byType[k] = { label: k, value: 0, n: 0 });
    t.value += a.accepted; t.n += 1;
  });
  var types = Object.keys(byType).map(function (k) { return byType[k]; }).sort(function (a, b) { return b.value - a.value; });
  var coupons = A.filter(function (a) { return a.type !== "Bill"; });
  // 10-year notes; reopenings are labeled by remaining term, e.g. "9-Year 10-Month".
  var latestTen = A.filter(function (a) { return a.type === "Note" && /^(10-Year|9-Year)/.test(a.term) && a.rate != null; })
    .sort(function (a, b) { return b.date.localeCompare(a.date); })[0];

  O.tiles($("tiles"), [
    { label: "Sold at auction", value: f.money(total), sub: f.date(first) + " – " + f.date(lastD) },
    { label: "Auctions held", value: String(A.length), sub: coupons.length + " notes, bonds, TIPS and FRNs" },
    { label: "Bills share", value: f.pct(100 * A.filter(function (a) { return a.type === "Bill"; }).reduce(function (s, a) { return s + a.accepted; }, 0) / total, 0), sub: "Short-term debt of a year or less" },
    { label: "Latest 10-year note", value: latestTen ? f.pct(latestTen.rate, 3) : "n/a", sub: latestTen ? "Auction of " + f.date(latestTen.date) : "" }
  ]);
  $("mix-sub").textContent = "Auctions from " + f.date(first) + " to " + f.date(lastD) + ", the latest in the published dataset.";

  var sel = $("type");
  [["", "All types"]].concat(types.map(function (t) { return [t.label, t.label]; })).forEach(function (p) {
    var o = htmlEl("option", null, p[1]); o.value = p[0]; sel.appendChild(o);
  });
  sel.addEventListener("change", function () { ui.type = sel.value; renderTable(); });

  function renderTable() {
    var rows = A.filter(function (a) { return !ui.type || kind(a) === ui.type; });
    O.table($("list-table"),
      [{ label: "Auction" }, { label: "Security" }, { label: "Amount", num: 1 }, { label: "Rate", num: 1 }, { label: "Bid-to-cover", num: 1 }, { label: "Matures" }],
      rows.map(function (a) {
        return [{ t: a.date, v: a.date }, kind(a) + ", " + a.term + (a.reopening ? " (reopening)" : ""), { t: f.money(a.accepted), v: a.accepted },
          { t: a.rate == null ? "n/a" : f.pct(a.rate, 3), v: a.rate }, { t: a.btc == null ? "n/a" : a.btc.toFixed(2), v: a.btc }, { t: a.maturity, v: a.maturity }];
      }), { sortable: true, sortCol: 0, sortDir: -1 });
  }

  function renderChart() {
    O.hbar($("mix-chart"), types.map(function (t) {
      return { label: t.label, value: t.value, tipRows: [{ value: f.money(t.value), label: "sold" }, { value: String(t.n), label: "auctions" },
        { value: f.pct(100 * t.value / total), label: "of the total" }] };
    }), { format: function (v) { return f.money(v); }, axisFormat: function (v) { return v ? "$" + (v / 1e12).toFixed(1) + "T" : "0"; }, rowH: 28, labelW: 160,
      ariaLabel: "Treasury auction amounts by security type." });
  }

  $("fetched").textContent = "Data fetched " + D.meta.fetched + ".";
  renderTable(); renderChart();
  O.onResize(document.querySelector(".page"), renderChart);
})();
