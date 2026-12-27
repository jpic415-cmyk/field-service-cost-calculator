/* Pricing engine for the Field Service Software Cost Calculator.
   Works in the browser (window.FieldCalc) and in Node (module.exports). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.FieldCalc = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var FEATURES = ["quickbooks", "sms", "booking", "gps", "proposals"];
  var FEATURE_LABELS = {
    quickbooks: "QuickBooks sync",
    sms: "Automated SMS / reminders",
    booking: "Online booking",
    gps: "GPS / dispatch routing",
    proposals: "Proposals / good-better-best"
  };

  function clampInt(n, min, max, fallback) {
    n = Math.round(Number(n));
    if (!isFinite(n)) return fallback;
    if (n < min) return min;
    if (n > max) return max;
    return n;
  }
  function clampNum(n, min, max, fallback) {
    n = Number(n);
    if (!isFinite(n)) return fallback;
    if (n < min) return min;
    if (n > max) return max;
    return n;
  }
  function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }
  function money(n) {
    if (n == null || !isFinite(n)) return "—";
    var rounded = round2(n);
    var s = rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(2);
    var parts = s.split(".");
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return "$" + parts.join(".");
  }

  function normalize(input) {
    input = input || {};
    var features = {};
    FEATURES.forEach(function (f) { features[f] = !!input[f]; });
    return {
      users: clampInt(input.users == null ? 1 : input.users, 1, 25, 1),
      jobs: clampInt(input.jobs == null ? 40 : input.jobs, 20, 1000, 40),
      cardVolume: clampNum(input.cardVolume == null ? 0 : input.cardVolume, 0, 100000, 0),
      billing: input.billing === "annual" ? "annual" : "monthly",
      features: features
    };
  }

  function meets(planFeatures, wanted) {
    for (var i = 0; i < FEATURES.length; i++) {
      var f = FEATURES[i];
      if (wanted[f] && !planFeatures[f]) return false;
    }
    return true;
  }

  function featureLists(planFeatures, wanted) {
    var included = [], missing = [], unmet = [];
    FEATURES.forEach(function (f) {
      if (planFeatures[f]) included.push(FEATURE_LABELS[f]);
      else missing.push(FEATURE_LABELS[f]);
      if (wanted[f] && !planFeatures[f]) unmet.push(FEATURE_LABELS[f]);
    });
    return { included: included, missing: missing, unmet: unmet };
  }

  function cardFee(card, volume, jobs) {
    if (!card || volume <= 0) return 0;
    return volume * card.percent + jobs * (card.fixed || 0);
  }

  function vendorById(data, id) {
    return data.vendors.find(function (v) { return v.id === id; });
  }

  function priceForBilling(tier, billing) {
    return billing === "annual" ? tier.annual : tier.monthly;
  }

  function jobberQuote(v, s) {
    var best = null;
    v.plans.forEach(function (plan) {
      if (!meets(plan.features, s.features)) return;
      plan.tiers.forEach(function (tier) {
        var base = priceForBilling(tier, s.billing);
        var extraUsers = 0;
        var software = base;
        if (s.users > tier.included) {
          // A smaller tier can add users at $29/mo. A tier only covers up to its included count
          // unless extra users are added. Compare both: pay the tier that includes the team,
          // or add $29 users on a smaller tier.
          extraUsers = s.users - tier.included;
          software = base + extraUsers * v.extraUserMonthly;
        }
        // If this tier includes more users than needed, it is still valid.
        if (s.users <= tier.included) {
          extraUsers = 0;
          software = base;
        }
        var candidate = { plan: plan, tier: tier, software: software, extraUsers: extraUsers, base: base };
        if (!best || candidate.software < best.software - 0.001) best = candidate;
      });
      // Also allow adding users onto a tier whose included count is below the team,
      // which is already handled above. Tiers that include the team are handled too.
    });
    if (!best) return unavailable(v, "No published Jobber plan includes every selected feature.");
    var lists = featureLists(best.plan.features, s.features);
    var notes = [];
    if (best.extraUsers) notes.push(best.extraUsers + " extra user" + (best.extraUsers === 1 ? "" : "s") + " at $29/mo.");
    if (s.users > 15) notes.push("For 16 or more users, Jobber starts from the 15-user plan plus $29/mo per extra user.");
    notes.push("Introductory Jobber discounts that end Dec 31, 2026 are not included.");
    return finish(v, s, {
      plan: best.plan.name,
      software: best.software,
      base: best.base,
      extraUsers: best.extraUsers,
      extraUserFee: best.extraUsers * v.extraUserMonthly,
      breakdown: money(best.base) + " " + best.plan.name + (best.extraUsers ? " + " + best.extraUsers + " × $29 extra users" : " · " + best.tier.included + " user" + (best.tier.included === 1 ? "" : "s") + " included"),
      lists: lists,
      notes: notes,
      annualSavingsMonthly: annualSavingsJobber(v, s, best)
    });
  }

  function annualSavingsJobber(v, s, chosenAnnualContext) {
    // Savings of annual prepaid vs monthly no-commitment, for the cheapest plan under each billing mode.
    var annual = cheapestJobberSoftware(v, s, "annual");
    var monthly = cheapestJobberSoftware(v, s, "monthly");
    if (annual == null || monthly == null) return 0;
    return round2((monthly - annual) * 12);
  }
  function cheapestJobberSoftware(v, s, billing) {
    var best = null;
    v.plans.forEach(function (plan) {
      if (!meets(plan.features, s.features)) return;
      plan.tiers.forEach(function (tier) {
        var base = priceForBilling(tier, billing);
        var extra = s.users > tier.included ? (s.users - tier.included) * v.extraUserMonthly : 0;
        var software = base + extra;
        if (best == null || software < best) best = software;
      });
    });
    return best;
  }

  function hcpQuote(v, s) {
    var best = null;
    v.plans.forEach(function (plan) {
      if (!meets(plan.features, s.features)) return;
      var extraUsers = 0;
      if (s.users > plan.included) {
        if (plan.extraUser == null) return; // extra-user price not published for Basic or Essentials
        extraUsers = s.users - plan.included;
      }
      var base = s.billing === "annual" ? plan.annual : plan.monthly;
      var software = base + extraUsers * (plan.extraUser || 0);
      var candidate = { plan: plan, base: base, software: software, extraUsers: extraUsers };
      if (!best || candidate.software < best.software - 0.001) best = candidate;
    });
    if (!best) return unavailable(v, "No published Housecall Pro plan fits this team and feature set. Extra-user prices are published only for MAX ($35/mo).");
    var lists = featureLists(best.plan.features, s.features);
    var notes = [];
    if (best.extraUsers) notes.push(best.extraUsers + " extra user" + (best.extraUsers === 1 ? "" : "s") + " at $35/mo on MAX.");
    notes.push("The 50% off for 3 months offer is not included.");
    var annual = cheapestHcp(v, s, "annual");
    var monthly = cheapestHcp(v, s, "monthly");
    return finish(v, s, {
      plan: best.plan.name,
      software: best.software,
      base: best.base,
      extraUsers: best.extraUsers,
      extraUserFee: best.extraUsers * (best.plan.extraUser || 0),
      breakdown: money(best.base) + " " + best.plan.name + " · " + best.plan.included + " user" + (best.plan.included === 1 ? "" : "s") + " included" + (best.extraUsers ? " + " + best.extraUsers + " × $35" : ""),
      lists: lists,
      notes: notes,
      annualSavings: annual != null && monthly != null ? round2((monthly - annual) * 12) : 0
    });
  }
  function cheapestHcp(v, s, billing) {
    var best = null;
    v.plans.forEach(function (plan) {
      if (!meets(plan.features, s.features)) return;
      if (s.users > plan.included && plan.extraUser == null) return;
      var extra = s.users > plan.included ? (s.users - plan.included) * plan.extraUser : 0;
      var software = (billing === "annual" ? plan.annual : plan.monthly) + extra;
      if (best == null || software < best) best = software;
    });
    return best;
  }

  function sm8Quote(v, s) {
    var best = null;
    v.plans.forEach(function (plan) {
      if (!meets(plan.features, s.features)) return;
      if (plan.users != null && s.users > plan.users) return;
      var over = 0;
      if (s.jobs > plan.jobs) {
        if (plan.extraJob == null) return;
        over = s.jobs - plan.jobs;
      }
      var software = plan.monthly + over * (plan.extraJob || 0);
      var candidate = { plan: plan, software: software, over: over };
      if (!best || candidate.software < best.software - 0.001) best = candidate;
    });
    if (!best) return unavailable(v, "No ServiceM8 plan fits this team, job volume, and feature set.");
    var lists = featureLists(best.plan.features, s.features);
    var notes = ["ServiceM8 publishes one monthly price. No annual discount is listed, so annual and monthly software prices match."];
    if (best.plan.id === "free") notes.push("Free is limited to 1 user and 30 jobs a month. SMS is 10¢ each on Free; SMS volume is not included in this total.");
    if (best.over) notes.push(best.over + " jobs above 1,500 at 20¢ each.");
    if (s.features.proposals) notes.push("ServiceM8 Proposals start on Growing. Quote Options are listed on every plan.");
    return finish(v, s, {
      plan: best.plan.name,
      software: best.software,
      base: best.plan.monthly,
      extraUsers: 0,
      extraUserFee: 0,
      breakdown: money(best.plan.monthly) + " " + best.plan.name + " · up to " + (best.plan.jobs === 1500 ? "1,500+" : best.plan.jobs) + " jobs · " + (best.plan.users === 1 ? "1 user" : "unlimited users") + (best.over ? " + " + best.over + " × 20¢" : ""),
      lists: lists,
      notes: notes,
      annualSavings: 0
    });
  }

  function gorillaMonthly(planId, routes) {
    if (planId === "basic") {
      var p = 49;
      if (routes >= 2) p += 50;
      if (routes >= 3) p += 50;
      if (routes >= 4) p += (routes - 3) * 30;
      return p;
    }
    if (planId === "pro") return 99 + Math.max(0, routes - 1) * 50;
    // Growth: route 2 +100; routes 3-4 +50; 5 routes = 499; then +50
    if (routes <= 1) return 149;
    if (routes === 2) return 249;
    if (routes === 3) return 299;
    if (routes === 4) return 349;
    return 499 + Math.max(0, routes - 5) * 50;
  }

  function gorillaQuote(v, s) {
    var routes = s.users; // solo-tech assumption: one route per user
    var best = null;
    v.plans.forEach(function (plan) {
      if (!meets(plan.features, s.features)) return;
      var monthly = gorillaMonthly(plan.id, routes);
      var sms = s.features.sms ? v.smsNumberMonthly : 0;
      var softwareMonthly = monthly + sms;
      var software = s.billing === "annual" ? (monthly * 11) / 12 + sms : softwareMonthly;
      var candidate = { plan: plan, software: software, monthlyList: monthly, sms: sms };
      if (!best || candidate.software < best.software - 0.001) best = candidate;
    });
    if (!best) return unavailable(v, "No GorillaDesk plan includes every selected feature.");
    var lists = featureLists(best.plan.features, s.features);
    var notes = ["Priced per route. This estimate treats each user as one solo route. Crews that share a route can cost less."];
    if (best.sms) notes.push("Automated SMS adds the $5/mo local SMS number. Text credit packs are extra and not included.");
    notes.push("Yearly billing is one month free (11 × the monthly price).");
    var annualMonthly = (best.monthlyList * 11) / 12 + best.sms;
    var monthlyPay = best.monthlyList + best.sms;
    return finish(v, s, {
      plan: best.plan.name,
      software: best.software,
      base: best.monthlyList,
      extraUsers: Math.max(0, routes - 1),
      extraUserFee: best.monthlyList - gorillaMonthly(best.plan.id, 1),
      breakdown: money(best.monthlyList) + " " + best.plan.name + " · " + routes + " route" + (routes === 1 ? "" : "s") + (best.sms ? " + $5 SMS number" : ""),
      lists: lists,
      notes: notes,
      annualSavings: round2((monthlyPay - annualMonthly) * 12)
    });
  }

  function unavailable(v, reason) {
    return { id: v.id, name: v.name, available: false, quoteOnly: !!v.quoteOnly, reason: reason, notes: [] };
  }

  function finish(v, s, extra) {
    var processing = cardFee(v.card, s.cardVolume, s.jobs);
    var software = round2(extra.software);
    var total = round2(software + processing);
    return {
      id: v.id,
      name: v.name,
      available: true,
      quoteOnly: false,
      plan: extra.plan,
      softwareMonthly: software,
      processingMonthly: round2(processing),
      monthly: total,
      annualTotal: round2(total * 12),
      annualSavings: extra.annualSavings != null ? extra.annualSavings : (extra.annualSavingsMonthly || 0),
      base: extra.base,
      extraUserFee: round2(extra.extraUserFee || 0),
      breakdown: extra.breakdown,
      included: extra.lists.included,
      missing: extra.lists.missing,
      notes: extra.notes || [],
      cardLabel: v.card ? v.card.label : ""
    };
  }

  function workizQuote(v, s) {
    var plans = v.plans.filter(function (p) { return meets(p.features, s.features); });
    return {
      id: v.id,
      name: v.name,
      available: false,
      quoteOnly: true,
      plan: plans.length ? plans[0].name : null,
      reason: plans.length
        ? "Quote only. Workiz does not publish a dollar price (Request pricing). " + plans[0].name + " is the lowest listed plan that matches the selected features."
        : "Quote only, and no listed Workiz plan matches every selected feature.",
      included: plans.length ? featureLists(plans[0].features, s.features).included : [],
      missing: plans.length ? featureLists(plans[0].features, s.features).missing : [],
      notes: [v.quoteNote]
    };
  }

  function compare(data, input) {
    var s = normalize(input);
    var quotes = [];
    data.vendors.forEach(function (v) {
      if (v.id === "jobber") quotes.push(jobberQuote(v, s));
      else if (v.id === "housecall") quotes.push(hcpQuote(v, s));
      else if (v.id === "servicem8") quotes.push(sm8Quote(v, s));
      else if (v.id === "gorilladesk") quotes.push(gorillaQuote(v, s));
      else if (v.id === "workiz") quotes.push(workizQuote(v, s));
    });
    var priced = quotes.filter(function (q) { return q.available; }).sort(function (a, b) { return a.monthly - b.monthly || a.name.localeCompare(b.name); });
    var rest = quotes.filter(function (q) { return !q.available; });
    var ordered = priced.concat(rest);
    var cheapestIds = [];
    if (priced.length) {
      var low = priced[0].monthly;
      priced.forEach(function (q) { if (Math.abs(q.monthly - low) < 0.006) cheapestIds.push(q.id); });
    }
    return { input: s, quotes: ordered, cheapestIds: cheapestIds };
  }

  return {
    compare: compare,
    normalize: normalize,
    money: money,
    gorillaMonthly: gorillaMonthly,
    FEATURE_LABELS: FEATURE_LABELS
  };
});
