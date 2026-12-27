/* UI layer. Affiliate hrefs come from data/affiliate-links.json via assets/data.js. */
(function () {
  "use strict";
  var C = window.FieldCalc;
  var P = window.PRICING_DATA;
  var L = window.AFFILIATE_LINKS;

  function linkFor(id) {
    var e = L && L.links && L.links[id];
    if (!e) return { href: "#", placeholder: true };
    var placeholder = !e.url || e.url.indexOf("PLACEHOLDER_SWAP_AFTER_APPROVAL") !== -1;
    return { href: placeholder ? e.fallback : e.url, placeholder: placeholder };
  }
  function wireStaticLinks() {
    var anchors = document.querySelectorAll("a[data-affiliate]");
    for (var i = 0; i < anchors.length; i++) {
      var a = anchors[i];
      var l = linkFor(a.getAttribute("data-affiliate"));
      a.setAttribute("href", l.href);
      a.setAttribute("rel", "sponsored noopener");
      a.setAttribute("target", "_blank");
    }
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function initCalculator(rootEl) {
    var state = {
      users: Number(rootEl.getAttribute("data-default-users") || 1),
      jobs: Number(rootEl.getAttribute("data-default-jobs") || 40),
      cardVolume: Number(rootEl.getAttribute("data-default-volume") || 0),
      billing: "monthly",
      quickbooks: false, sms: false, booking: false, gps: false, proposals: false
    };
    var results = rootEl.querySelector("[data-results]");
    var highlights = rootEl.querySelector("[data-highlights]");
    var summary = rootEl.querySelector("[data-summary]");

    function syncInputs() {
      [["users", "[data-users-slider]", "[data-users-number]"], ["jobs", "[data-jobs-slider]", "[data-jobs-number]"], ["cardVolume", "[data-vol-slider]", "[data-vol-number]"]].forEach(function (row) {
        var s = rootEl.querySelector(row[1]);
        var n = rootEl.querySelector(row[2]);
        if (s) s.value = state[row[0]];
        if (n) n.value = state[row[0]];
      });
    }

    function render() {
      var r = C.compare(P, state);
      state.users = r.input.users;
      state.jobs = r.input.jobs;
      state.cardVolume = r.input.cardVolume;
      syncInputs();
      var view = state.billing === "annual" ? "annual" : "monthly";
      if (summary) {
        summary.textContent = "True monthly cost for " + state.users + " user" + (state.users === 1 ? "" : "s") +
          ", " + state.jobs + " jobs/month, " + C.money(state.cardVolume) + " card volume, " +
          (view === "annual" ? "annual billing" : "monthly billing") + ". Sorted lowest to highest. Quote-only vendors are listed after priced plans.";
      }
      var cheapest = r.quotes.filter(function (q) { return r.cheapestIds.indexOf(q.id) !== -1; });
      var hl = "";
      hl += '<div class="hl"><div class="k">Lowest true cost</div><div class="v">' + (cheapest.length ? esc(cheapest.map(function (q) { return q.name; }).join(" & ")) : "No priced match") + '</div><div class="d">' +
        (cheapest[0] ? C.money(view === "annual" ? cheapest[0].annualTotal : cheapest[0].monthly) + (view === "annual" ? "/yr" : "/mo") + " · " + esc(cheapest[0].plan) : "") + "</div></div>";
      hl += '<div class="hl"><div class="k">Your shop</div><div class="v">' + state.users + " user" + (state.users === 1 ? "" : "s") + '</div><div class="d">' + state.jobs + " jobs · " + C.money(state.cardVolume) + " cards</div></div>";
      var wanted = ["quickbooks", "sms", "booking", "gps", "proposals"].filter(function (f) { return state[f]; });
      hl += '<div class="hl"><div class="k">Must-have features</div><div class="v">' + (wanted.length ? wanted.length + " selected" : "Any plan") + '</div><div class="d">Ranked by true cost, never by commission.</div></div>';
      if (highlights) highlights.innerHTML = hl;

      var html = "";
      r.quotes.forEach(function (q) {
        var isCheap = r.cheapestIds.indexOf(q.id) !== -1;
        var l = linkFor(q.id);
        html += '<article class="card' + (isCheap ? " cheapest" : "") + (q.quoteOnly ? " quote" : "") + '" data-provider="' + q.id + '">';
        html += '<div class="card-top"><h3>' + esc(q.name) + '</h3><div class="badges">';
        if (isCheap) html += '<span class="badge good">Lowest true cost</span>';
        if (q.quoteOnly) html += '<span class="badge">Quote only</span>';
        html += "</div></div>";
        if (q.available) {
          var shown = view === "annual" ? q.annualTotal : q.monthly;
          html += '<div class="price" data-price="' + q.monthly + '" data-software="' + q.softwareMonthly + '" data-processing="' + q.processingMonthly + '">' + C.money(shown) + "<small>" + (view === "annual" ? "/yr" : "/mo") + "</small></div>";
          html += '<div class="meta">Plan: <strong>' + esc(q.plan) + "</strong></div>";
          html += '<div class="meta">Software ' + C.money(q.softwareMonthly) + "/mo · Card processing " + C.money(q.processingMonthly) + "/mo</div>";
          html += '<div class="meta">' + esc(q.breakdown) + "</div>";
          if (q.annualSavings > 0) html += '<div class="meta">Annual billing saves about ' + C.money(q.annualSavings) + "/yr on software vs monthly billing.</div>";
          else html += '<div class="meta">No published annual discount on this plan.</div>';
          html += '<ul class="includes">' + q.included.map(function (x) { return "<li>Includes " + esc(x) + "</li>"; }).join("") + "</ul>";
          if (q.missing && q.missing.length) html += '<p class="note">Not included: ' + esc(q.missing.join(", ")) + "</p>";
          if (q.cardLabel) html += '<p class="note">Processing basis: ' + esc(q.cardLabel) + ".</p>";
          if (q.notes && q.notes.length) html += '<p class="note">' + esc(q.notes.join(" ")) + "</p>";
        } else {
          html += '<div class="price">Quote only</div><div class="meta">' + esc(q.reason) + "</div>";
          if (q.included && q.included.length) html += '<ul class="includes">' + q.included.map(function (x) { return "<li>Includes " + esc(x) + "</li>"; }).join("") + "</ul>";
        }
        html += '<a class="btn' + (isCheap ? "" : " secondary") + '" data-affiliate="' + q.id + '" href="' + esc(l.href) + '" target="_blank" rel="sponsored noopener">' + (q.quoteOnly ? "Request " : "See ") + esc(q.name) + " pricing</a>";
        html += "</article>";
      });
      if (results) results.innerHTML = html;
    }

    function bindPair(sliderSel, numberSel, key) {
      var slider = rootEl.querySelector(sliderSel);
      var number = rootEl.querySelector(numberSel);
      function from(el) { state[key] = el.value; render(); }
      if (slider) slider.addEventListener("input", function () { from(slider); });
      if (number) number.addEventListener("input", function () { from(number); });
      if (number) number.addEventListener("change", function () { from(number); });
    }
    bindPair("[data-users-slider]", "[data-users-number]", "users");
    bindPair("[data-jobs-slider]", "[data-jobs-number]", "jobs");
    bindPair("[data-vol-slider]", "[data-vol-number]", "cardVolume");
    ["quickbooks", "sms", "booking", "gps", "proposals"].forEach(function (f) {
      var el = rootEl.querySelector("[data-feature='" + f + "']");
      if (el) el.addEventListener("change", function () { state[f] = el.checked; render(); });
    });
    var bills = rootEl.querySelectorAll("[data-billing]");
    for (var i = 0; i < bills.length; i++) {
      bills[i].addEventListener("click", function (e) {
        state.billing = e.currentTarget.getAttribute("data-billing");
        for (var j = 0; j < bills.length; j++) bills[j].setAttribute("aria-pressed", String(bills[j] === e.currentTarget));
        render();
      });
    }
    render();
  }

  document.addEventListener("DOMContentLoaded", function () {
    wireStaticLinks();
    var stamps = document.querySelectorAll("[data-verified-stamp]");
    for (var i = 0; i < stamps.length; i++) stamps[i].textContent = P.verifiedLabel;
    var calcs = document.querySelectorAll("[data-calculator]");
    for (var j = 0; j < calcs.length; j++) initCalculator(calcs[j]);
  });
})();
