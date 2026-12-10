(function () {
  "use strict";
  var S = window.DEBT_DATA, O = window.ODP, f = O.fmt, $ = O.$;
  var year = Math.max.apply(null, S.states.map(function (r) { return r.fiscal_year; }));
  var LABELS = ["", "1 · Very low", "2 · Low", "3 · Moderate", "4 · High", "5 · Very high"];
  var ui = { level: "states" };

  // Quintile score: 1 = least debt in the group, 5 = most.
  function scores(rows, key) {
    var sorted = rows.slice().sort(function (a, b) { return a[key] - b[key]; }), n = sorted.length, out = new Map();
    sorted.forEach(function (r, i) { out.set(r, Math.min(5, Math.floor(i * 5 / n) + 1)); });
    return out;
  }
  var pending = { t: "Not yet tracked", v: null };

  function render() {
    var host = $("ratings-table");
    if (ui.level === "states") {
      var rows = S.states.filter(function (r) { return r.fiscal_year === year && !r.is_dc; });
      var sc = scores(rows, "debt_to_gdp_pct");
      $("table-sub").textContent = "50 states, FY" + year + ". Agency columns are placeholders. The leverage score ranks each state's debt to GDP against the other states.";
      O.table(host,
        [{ label: "State" }, { label: "Moody's" }, { label: "S&P" }, { label: "Fitch" }, { label: "Debt to GDP", num: 1 }, { label: "Debt per person", num: 1 }, { label: "Leverage score (prototype)" }],
        rows.map(function (r) {
          var s = sc.get(r);
          return [r.state_name, pending, pending, pending, { t: f.pct(r.debt_to_gdp_pct, 2), v: r.debt_to_gdp_pct },
            { t: f.usd(r.debt_per_capita), v: r.debt_per_capita }, { t: LABELS[s], v: s }];
        }), { sortable: true, sortCol: 4, sortDir: -1 });
      $("table-note").textContent = "Select a column heading to sort. Debt to GDP is the main burden measure; debt per person is shown for reference.";
    } else if (ui.level === "cities") {
      var cities = S.cities.filter(function (c) { return c.fiscal_year === year; });
      var cs = scores(cities, "debt_per_capita");
      $("table-sub").textContent = "Five large cities plus Washington, DC, FY" + year + ". Leverage is scored on debt per resident because city GDP is not published consistently.";
      O.table(host,
        [{ label: "City" }, { label: "Moody's" }, { label: "S&P" }, { label: "Fitch" }, { label: "Debt per person", num: 1 }, { label: "Leverage score (prototype)" }],
        cities.map(function (c) {
          var s = cs.get(c);
          return [c.name, pending, pending, pending, { t: f.usd(c.debt_per_capita), v: c.debt_per_capita }, { t: LABELS[s], v: s }];
        }), { sortable: true, sortCol: 4, sortDir: -1 });
      $("table-note").textContent = "With only six cities a quintile score is rough. City governments also differ in what they include (see the notes on the States & Cities page).";
    } else {
      $("table-sub").textContent = "Country ratings and scores are planned. The World page already has debt to GDP for about 190 countries, which will feed the leverage factor.";
      host.replaceChildren(O.htmlEl("p", "empty", "Sovereign ratings and country scores are coming in a later round."));
      $("table-note").textContent = "";
    }
  }

  document.querySelectorAll("[data-level]").forEach(function (b) {
    b.addEventListener("click", function () {
      ui.level = b.getAttribute("data-level");
      document.querySelectorAll("[data-level]").forEach(function (x) { x.setAttribute("aria-pressed", String(x === b)); });
      render();
    });
  });
  render();
})();
