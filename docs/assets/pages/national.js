(function () {
  "use strict";
  var D = window.NATIONAL, O = window.ODP, f = O.fmt, $ = O.$;

  var p = D.penny;
  var people = D.population.thousands * 1000;
  var b = D.budget;
  var deficit = b.total_outlays - b.total_receipts;
  var interest = b.functions.filter(function (x) { return x.name === "Net Interest"; })[0];
  var h = D.holders;

  function renderStatic() {
    $("penny-total").textContent = f.full(p.total);
    $("penny-caption").textContent = "As of " + f.date(p.date) + ", the latest Treasury figure.";
    O.tiles($("penny-tiles"), [
      { label: "Held by the public", value: f.money(p.public), sub: f.pct(100 * p.public / p.total) + " of the total: owed to investors" },
      { label: "Intragovernmental", value: f.money(p.intragov), sub: f.pct(100 * p.intragov / p.total) + " of the total: owed to trust funds" },
      { label: "Per person", value: f.usd(p.total / people), sub: "U.S. population " + f.month(D.population.date) },
      { label: "Debt to GDP", value: f.pct(D.gdp_ratio.pct, 0), sub: "Total debt, " + f.quarter(D.gdp_ratio.date) }
    ]);

    $("budget-title").textContent = "The federal budget, fiscal year " + b.fy;
    O.tiles($("budget-tiles"), [
      { label: "Receipts", value: f.money(b.total_receipts), sub: "Taxes and other income" },
      { label: "Outlays", value: f.money(b.total_outlays), sub: "Net spending" },
      { label: "Deficit", value: f.money(deficit), sub: f.pct(100 * deficit / b.total_outlays) + " of spending was borrowed" },
      { label: "Net interest", value: f.money(interest.amt), sub: f.pct(100 * interest.amt / b.total_outlays) + " of spending" }
    ]);
    $("receipts-sub").textContent = "Receipts by source, FY" + b.fy + " (October " + (b.fy - 1) + " to September " + b.fy + ").";
    $("outlays-sub").textContent = "Net outlays by budget function, FY" + b.fy + ". Highest first.";

    var neg = b.functions.filter(function (x) { return x.amt < 0; });
    $("outlays-note").textContent = neg.length ? "Not drawn: " + neg.map(function (x) { return x.name + " (" + f.money(x.amt) + ")"; }).join("; ") +
      ". These are negative because collections in them exceed spending; they are included in total outlays and in the table." : "";

    O.tiles($("holder-tiles"), [
      { label: "Held by foreign investors", value: f.money(h.total * 1e9), sub: f.month(h.month + "-01") },
      { label: "Share of debt held by the public", value: f.pct(100 * h.total * 1e9 / h.public_debt, 0), sub: "Public debt " + f.money(h.public_debt) + " on " + f.date(h.public_debt_date) },
      { label: "Foreign governments", value: f.money(h.official * 1e9), sub: "Central banks and official institutions" },
      { label: "Foreign private investors", value: f.money((h.total - h.official) * 1e9), sub: "Banks, funds, companies, individuals" }
    ]);
    $("holders-sub").textContent = "Holdings at the end of " + f.month(h.month + "-01") + ", top " + h.rows.length +
      " countries. Hover for the change from " + f.month(h.year_ago_month + "-01") + ".";

    var latest = D.rates.rows;
    $("rates-sub").textContent = "Month-end " + f.date(D.rates.date) + ". Marketable securities trade in the market; non-marketable ones are mostly held by federal trust funds.";
    O.table($("rates-table"), [{ label: "Security" }, { label: "Rate", num: 1 }],
      latest.map(function (r) { return [/^Total/.test(r.desc) ? r.desc : r.desc + (r.type === "Marketable" ? "" : " (non-marketable)"), f.pct(r.rate, 3)]; }),
      { rowClass: function (i) { return /^Total/.test(latest[i].desc) ? "hl" : null; } });

    $("fetched").textContent = "Data fetched " + D.meta.fetched + ".";

    O.table($("hist-table"), [{ label: "Fiscal year" }, { label: "Debt outstanding", num: 1 }, { label: "Change", num: 1 }],
      D.history.slice().reverse().map(function (r, i, arr) {
        var prev = arr[i + 1];
        return ["FY" + r.fy, f.money(r.debt), prev ? f.signedPct(100 * (r.debt - prev.debt) / prev.debt) : ""];
      }));
    O.table($("receipts-table"), [{ label: "Source" }, { label: "FY" + b.fy, num: 1 }, { label: "Share", num: 1 }],
      b.receipts.map(function (r) { return [r.name, f.money(r.amt), f.pct(100 * r.amt / b.total_receipts)]; }));
    O.table($("outlays-table"), [{ label: "Function" }, { label: "FY" + b.fy, num: 1 }, { label: "FY" + (b.fy - 1), num: 1 }, { label: "Change", num: 1 }, { label: "Share", num: 1 }],
      b.functions.map(function (r) {
        return [r.name, f.money(r.amt), f.money(r.prior), r.prior > 0 ? f.signedPct(100 * (r.amt - r.prior) / r.prior) : "", f.pct(100 * r.amt / b.total_outlays)];
      }));
    O.table($("holders-table"), [{ label: "Country" }, { label: f.month(h.month + "-01"), num: 1 }, { label: f.month(h.year_ago_month + "-01"), num: 1 }, { label: "Change", num: 1 }],
      h.rows.map(function (r) { return [r.country, f.money(r.latest * 1e9), f.money(r.year_ago * 1e9), f.signedPct(100 * (r.latest - r.year_ago) / r.year_ago)]; })
        .concat([["All other countries", f.money(h.all_other * 1e9), "", ""], ["Total", f.money(h.total * 1e9), "", ""]]));
    O.table($("rate-table"), [{ label: "Month" }, { label: "Rate", num: 1 }],
      D.rates.history.slice().reverse().map(function (r) { return [f.month(r[0]), f.pct(r[1], 3)]; }));
  }

  function renderCharts() {
    O.line($("hist-chart"), [{ label: "Debt outstanding", color: "--s1", points: D.history.map(function (r) { return [r.fy, r.debt]; }) }], {
      yFormat: function (v) { return f.money(v); },
      axisFormat: function (v) { return "$" + Math.round(v / 1e12) + "T"; },
      tipX: function (x) { return "FY" + x + " (Sept 30)"; },
      ariaLabel: "Federal debt outstanding by fiscal year, FY" + D.history[0].fy + " to FY" + O.last(D.history).fy + "."
    });

    O.hbar($("receipts-chart"), b.receipts.map(function (r) {
      return { label: r.name, value: r.amt, tipRows: [{ value: f.money(r.amt) }, { value: f.pct(100 * r.amt / b.total_receipts), label: "of receipts" }] };
    }), { format: function (v) { return f.money(v, 2); }, axisFormat: function (v) { return "$" + (v / 1e12).toFixed(1) + "T"; },
      ariaLabel: "Federal receipts by source, FY" + b.fy + ". Values in the table." });

    O.hbar($("outlays-chart"), b.functions.filter(function (r) { return r.amt > 0; }).map(function (r) {
      return { label: r.name, value: r.amt, emphasis: r.name === "Net Interest",
        tipRows: [{ value: f.money(r.amt) }, { value: f.pct(100 * r.amt / b.total_outlays), label: "of outlays" },
          { value: r.prior > 0 ? f.signedPct(100 * (r.amt - r.prior) / r.prior) : "n/a", label: "vs FY" + (b.fy - 1) }] };
    }), { format: function (v) { return f.money(v, 2); }, axisFormat: function (v) { return "$" + (v / 1e12).toFixed(1) + "T"; },
      ariaLabel: "Federal outlays by function, FY" + b.fy + ". Values in the table." });

    O.hbar($("holders-chart"), h.rows.map(function (r) {
      return { label: r.country, value: r.latest * 1e9,
        tipRows: [{ value: f.money(r.latest * 1e9), label: f.month(h.month + "-01") },
          { value: f.money(r.year_ago * 1e9), label: f.month(h.year_ago_month + "-01") },
          { value: f.signedPct(100 * (r.latest - r.year_ago) / r.year_ago), label: "change" }] };
    }), { format: function (v) { return f.money(v); }, axisFormat: function (v) { return !v ? "0" : v >= 1e12 ? "$" + (v / 1e12).toFixed(1) + "T" : "$" + (v / 1e9).toFixed(0) + "B"; },
      ariaLabel: "Largest foreign holders of Treasury securities. Values in the table." });

    O.line($("rate-chart"), [{ label: "Average rate", color: "--s1", points: D.rates.history }], {
      xIsDate: true, yFormat: function (v) { return f.pct(v, 2); }, axisFormat: function (v) { return v + "%"; },
      tipX: function (x) { return f.month(x); },
      ariaLabel: "Average interest rate on marketable Treasury debt by month since 2001."
    });
  }

  renderStatic();
  renderCharts();
  O.onResize(document.querySelector(".page"), renderCharts);
})();
