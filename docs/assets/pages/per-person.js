(function () {
  "use strict";
  var N = window.NATIONAL, P = window.PERSONAL, S = window.DEBT_DATA, O = window.ODP, f = O.fmt, $ = O.$, htmlEl = O.htmlEl;
  var last = O.last;

  var popNow = last(P.population)[1] * 1000;
  var households = last(P.households)[1] * 1000;
  var fedPer = N.penny.total / popNow;

  // Latest Census fiscal year for state governments.
  var stateYear = Math.max.apply(null, S.states.map(function (r) { return r.fiscal_year; }));
  var states = S.states.filter(function (r) { return r.fiscal_year === stateYear; })
    .sort(function (a, b) { return a.state_name.localeCompare(b.state_name); });
  var byFips = {};
  states.forEach(function (r) { byFips[r.state_fips] = r; });

  var hh = last(P.household_total), mort = last(P.mortgages), rev = last(P.revolving), nonrev = last(P.nonrevolving);
  function perPersonOn(series, point) { var pop = O.asOf(P.population, point[0]) || last(P.population); return point[1] * 1e6 / (pop[1] * 1000); }
  var hhPer = perPersonOn(P.household_total, hh);

  var ui = { state: "06" };
  try { var saved = localStorage.getItem("odp-state"); if (saved && byFips[saved]) ui.state = saved; } catch (e) { /* storage unavailable */ }

  function buildFilters() {
    var sel = $("state");
    states.forEach(function (r) { var o = htmlEl("option", null, r.state_name); o.value = r.state_fips; sel.appendChild(o); });
    sel.value = ui.state;
    sel.addEventListener("change", function () {
      ui.state = sel.value;
      try { localStorage.setItem("odp-state", ui.state); } catch (e) { /* ignore */ }
      renderStack();
    });
  }

  function renderStack() {
    var st = byFips[ui.state];
    var layers = [
      { label: "Federal government", value: fedPer, note: "Total public debt " + f.money(N.penny.total) + " on " + f.date(N.penny.date) },
      { label: st.state_name + " state government", value: st.debt_per_capita, note: "FY" + stateYear + " long-term debt " + f.money(st.lt_debt_public_k * 1000) },
      { label: "Household debt (U.S. average)", value: hhPer, note: "Mortgages, cards, auto, student and other loans, " + f.quarter(hh[0]) }
    ];
    var total = layers.reduce(function (s, l) { return s + l.value; }, 0);
    $("stack-sub").textContent = "Debt per resident of " + st.state_name + ", in dollars. Government layers are debts you share as a taxpayer; the household layer is the average owed directly.";
    O.tiles($("stack-tiles"), [
      { label: "All three layers", value: f.usd(total), sub: "Per person" },
      { label: "Federal", value: f.usd(fedPer), sub: f.pct(100 * fedPer / total, 0) + " of the total" },
      { label: st.state_name, value: f.usd(st.debt_per_capita), sub: "State government, FY" + stateYear },
      { label: "Household", value: f.usd(hhPer), sub: "National average" }
    ]);
    O.hbar($("stack-chart"), layers.map(function (l) {
      return { label: l.label, value: l.value, tipRows: [{ value: f.usd(l.value), label: "per person" }], tipNote: l.note };
    }), { format: f.usd, axisFormat: function (v) { return v ? "$" + Math.round(v / 1000) + "K" : "$0"; }, rowH: 30, barH: 14, labelW: 210,
      ariaLabel: "Debt per person by layer: federal, state government and household." });
  }

  function renderHousehold() {
    var rows = [
      { label: "All household debt", p: hh, value: hhPer, emphasis: true },
      { label: "Home mortgages", p: mort, value: perPersonOn(P.mortgages, mort) },
      { label: "Auto, student and other loans", p: nonrev, value: perPersonOn(P.nonrevolving, nonrev) },
      { label: "Credit cards and other revolving", p: rev, value: perPersonOn(P.revolving, rev) }
    ];
    $("hh-sub").textContent = "Per U.S. resident. About " + f.num(households / 1e6, 0) + " million households means about " +
      f.usd(hh[1] * 1e6 / households) + " of debt per household.";
    O.hbar($("hh-chart"), rows.map(function (r) {
      return { label: r.label, value: r.value, emphasis: r.emphasis, color: r.emphasis ? "--s1" : "--s1",
        tipRows: [{ value: f.usd(r.value), label: "per person" }, { value: f.money(r.p[1] * 1e6), label: "nationally" }],
        tipNote: (r.label.indexOf("credit") >= 0 || r.label.indexOf("Auto") >= 0 ? "Monthly, " + f.month(r.p[0]) : "Quarterly, " + f.quarter(r.p[0])) };
    }), { format: f.usd, axisFormat: function (v) { return v ? "$" + Math.round(v / 1000) + "K" : "$0"; }, rowH: 28, labelW: 200,
      ariaLabel: "Household debt per person by type." });
    O.table($("hh-table"), [{ label: "Type" }, { label: "Per person", num: 1 }, { label: "Per household", num: 1 }, { label: "National total", num: 1 }, { label: "As of" }],
      rows.map(function (r) { return [r.label, f.usd(r.value), f.usd(r.p[1] * 1e6 / households), f.money(r.p[1] * 1e6), r.p[0]]; }));
  }

  function renderRates() {
    var cc = last(P.rates.credit_card), auto = last(P.rates.auto_48), mtg = last(P.rates.mortgage_30);
    var fedRate = N.rates.rows.filter(function (r) { return r.desc === "Total Interest-bearing Debt"; })[0];
    var rows = [
      ["Credit cards (all accounts)", f.pct(cc[1], 2), f.month(cc[0])],
      ["New car loan, 48 months", f.pct(auto[1], 2), f.month(auto[0])],
      ["30-year fixed mortgage, new loans", f.pct(mtg[1], 2), f.date(mtg[0])],
      ["U.S. Treasury, average on all its debt", fedRate ? f.pct(fedRate.rate, 2) : "n/a", f.date(N.rates.date)]
    ];
    O.table($("rates-table"), [{ label: "Borrowing" }, { label: "Rate", num: 1 }, { label: "As of" }], rows);
    var revPer = perPersonOn(P.revolving, rev);
    O.tiles($("interest-tiles"), [
      { label: "Credit card interest per person", value: f.usd(revPer * cc[1] / 100), sub: "per year, on " + f.usd(revPer) + " of revolving debt" },
      { label: "Federal interest per person", value: fedRate ? f.usd(fedPer * fedRate.rate / 100) : "n/a", sub: "per year, on " + f.usd(fedPer) + " of federal debt" }
    ]);
  }

  function renderTrends() {
    var fedPts = N.history.filter(function (r) { return r.fy >= 2000; }).map(function (r) {
      var d = r.fy + "-09-30", pop = O.asOf(P.population, d);
      return pop ? [d, r.debt / (pop[1] * 1000)] : null;
    }).filter(Boolean);
    var hhPts = P.household_total.map(function (pt) {
      var pop = O.asOf(P.population, pt[0]);
      return pop ? [pt[0], pt[1] * 1e6 / (pop[1] * 1000)] : null;
    }).filter(Boolean);
    var series = [{ label: "Federal debt", color: "--s1", points: fedPts }, { label: "Household debt", color: "--s2", points: hhPts }];
    O.legend($("trend-legend"), series.map(function (s) { return { label: s.label, color: s.color }; }));
    O.line($("trend-chart"), series, {
      xIsDate: true, yFormat: f.usd, axisFormat: function (v) { return v ? "$" + Math.round(v / 1000) + "K" : "$0"; },
      tipX: function (d) { return f.month(d); }, left: 56,
      ariaLabel: "Federal and household debt per person since 2000."
    });
    O.table($("trend-table"), [{ label: "Date" }, { label: "Federal per person", num: 1 }],
      fedPts.slice().reverse().map(function (p) { return ["FY" + p[0].slice(0, 4) + " (Sept 30)", f.usd(p[1])]; })
        .concat([["", ""]])
        .concat(hhPts.slice().reverse().map(function (p) { return ["Household, " + f.quarter(p[0]), f.usd(p[1])]; })));

    var rs = [
      { label: "Credit cards", color: "--s2", points: P.rates.credit_card },
      { label: "30-year mortgage", color: "--s1", points: monthly(P.rates.mortgage_30) },
      { label: "New car, 48 months", color: "--s3", points: P.rates.auto_48 }
    ];
    O.legend($("rate-legend"), rs.map(function (s) { return { label: s.label, color: s.color }; }));
    O.line($("rate-chart"), rs, {
      xIsDate: true, yFormat: function (v) { return f.pct(v, 2); }, axisFormat: function (v) { return v + "%"; },
      tipX: function (d) { return f.month(d); },
      ariaLabel: "Credit card, mortgage and car loan interest rates since 2000."
    });
    O.table($("rate-table"), [{ label: "Series" }, { label: "Date" }, { label: "Rate", num: 1 }],
      rs.reduce(function (acc, s) {
        return acc.concat(s.points.slice(-24).reverse().map(function (p) { return [s.label, p[0], f.pct(p[1], 2)]; }));
      }, []));
  }
  // Weekly mortgage rates -> last reading of each month, so the series lines up with the monthly ones.
  function monthly(series) {
    var out = {}, keys = [];
    series.forEach(function (p) { var k = p[0].slice(0, 7); if (!(k in out)) keys.push(k); out[k] = p; });
    return keys.map(function (k) { return [k + "-01", out[k][1]]; });
  }

  $("fetched").textContent = "Data fetched " + P.meta.fetched + ".";
  buildFilters();
  renderStack(); renderHousehold(); renderRates(); renderTrends();
  O.onResize(document.querySelector(".page"), function () { renderStack(); renderHousehold(); renderTrends(); });
})();
