(function () {
  "use strict";
  var N = window.NATIONAL, P = window.PERSONAL, W = window.WORLD, S = window.DEBT_DATA, I = window.ISSUANCE;
  var O = window.ODP, f = O.fmt, $ = O.$, last = O.last;

  var pop = last(P.population)[1] * 1000;
  var hh = last(P.household_total);
  var hhPop = O.asOf(P.population, hh[0]) || last(P.population);
  var b = N.budget;
  var interest = b.functions.filter(function (x) { return x.name === "Net Interest"; })[0];

  $("debt-total").textContent = f.full(N.penny.total);
  $("debt-caption").textContent = "Total public debt outstanding on " + f.date(N.penny.date) + ", U.S. Treasury.";
  O.tiles($("home-tiles"), [
    { label: "Per person", value: f.usd(N.penny.total / pop), sub: "Every U.S. resident's share" },
    { label: "Interest paid, FY" + b.fy, value: f.money(interest.amt), sub: f.pct(100 * interest.amt / b.total_outlays, 0) + " of federal spending" },
    { label: "Held by foreign investors", value: f.money(N.holders.total * 1e9), sub: "Largest holder: " + N.holders.rows[0].country },
    { label: "Household debt per person", value: f.usd(hh[1] * 1e6 / (hhPop[1] * 1000)), sub: "Mortgages, cards, auto and student loans" }
  ]);

  $("s-national").textContent = f.money(N.penny.total) + " owed";

  var fy = Math.max.apply(null, S.medians.map(function (m) { return m.fiscal_year; }));
  var med = S.medians.filter(function (m) { return m.fiscal_year === fy; })[0];
  $("s-states").textContent = f.pct(med.median_pct, 1) + " median debt to GDP";

  var yr = W.meta.projection_from - 1;
  var ranked = W.countries.filter(function (c) { return c.debt[yr] != null; }).sort(function (a, c) { return c.debt[yr] - a.debt[yr]; });
  var us = ranked.filter(function (c) { return c.iso === "USA"; })[0];
  $("s-world").textContent = us ? "U.S. ranks #" + (ranked.indexOf(us) + 1) + " of " + ranked.length : ranked.length + " countries";

  $("s-person").textContent = f.usd(N.penny.total / pop) + " federal, per person";

  var sold = I.auctions.reduce(function (s, a) { return s + a.accepted; }, 0);
  $("s-issuance").textContent = f.money(sold) + " sold at auction since " + f.month(I.meta.since);
})();
