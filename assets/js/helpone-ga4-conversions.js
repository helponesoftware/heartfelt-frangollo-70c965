/**
 * HelpOne GA4 conversion events (measurement ID G-JGSKFEED8X).
 * Lead events fire ONLY on successful conversion signals — never on raw button clicks.
 *
 * Events to mark as key events in GA4 Admin → Events → Mark as key event:
 *   1) generate_lead  — demo/contact interest + partner application success
 *   2) form_submit    — successful form completion (custom)
 *
 * Event params: form_id, form_name, page_path
 *
 * Where events fire:
 *   /partner-apply
 *        → on submit of the partner application (normal Netlify Forms POST; the
 *          browser only fires "submit" after its built-in validation passes),
 *          store sessionStorage h1_partner_submitted = timestamp.
 *   /partner-apply-thanks (and legacy /partners/apply-thanks if ever served)
 *        → generate_lead + form_submit ONLY if h1_partner_submitted is present
 *          and less than 30 minutes old. The flag is removed right away, so a
 *          reload, a direct visit or a crawler does not count as a lead.
 *   /contact-us
 *        → generate_lead + form_submit when the form reports "helpone:form_confirmed"
 *          (Netlify Forms accepted the submission), or when a FormSubmit AJAX call returns HTTP ok
 *   /gives
 *        → generate_lead + form_submit when the Gives form reports
 *          "helpone:form_confirmed" (Netlify Forms accepted the application)
 *   "Book a free demo" CTAs link to /contact-us — counted when that form succeeds.
 *   No Calendly embeds exist on the site (none invented).
 *
 * Also fires (all pages that load this file):
 *   start_trial_click — click on a "Start free trial" link (links to
 *        app.helponesoftware.com/demo, or any link whose text is "Start free trial"),
 *        including the header, mobile drawer, mobile sticky bar and footer.
 *        Params: page (location.pathname), section, link_url, link_text.
 *        Sent with transport_type "beacon" so it survives navigation.
 */
(function () {
  if (window.__helponeGa4Conversions) return;
  window.__helponeGa4Conversions = true;

  var MEASUREMENT_ID = "G-JGSKFEED8X";
  var PARTNER_FLAG = "h1_partner_submitted";
  var PARTNER_FLAG_MAX_AGE_MS = 30 * 60 * 1000;

  function pagePath() {
    try {
      var p = window.location.pathname || "";
      p = p.replace(/\/+$/, "") || "/";
      if (/\.html$/i.test(p)) p = p.replace(/\.html$/i, "");
      return p;
    } catch (e) {
      return "";
    }
  }

  function send(eventName, params) {
    var payload = {
      send_to: MEASUREMENT_ID,
      form_id: params.form_id || "",
      form_name: params.form_name || "",
      page_path: params.page_path || pagePath(),
    };

    function attempt() {
      try {
        window.dataLayer = window.dataLayer || [];
        if (typeof window.gtag === "function") {
          window.gtag("event", eventName, payload);
          return true;
        }
        // Queue in dataLayer until gtag.js defines gtag
        window.dataLayer.push(["event", eventName, payload]);
        return false;
      } catch (err) {
        console.warn("HelpOne GA4 conversion skipped", err);
        return false;
      }
    }

    if (attempt()) return;
    var tries = 0;
    var timer = setInterval(function () {
      tries += 1;
      if (attempt() || tries >= 40) clearInterval(timer);
    }, 250);
  }

  function fireLeadAndSubmit(formId, formName) {
    var base = { form_id: formId, form_name: formName, page_path: pagePath() };
    send("generate_lead", base);
    send("form_submit", base);
  }

  var path = pagePath();

  /* ---------- partner application: remember a real submit ---------- */
  function isPartnerApplyPath(p) {
    return p === "/partner-apply" || p === "/partners/apply";
  }

  function isPartnerForm(f) {
    if (!f || f.tagName !== "FORM") return false;
    var name = (f.getAttribute("name") || "").toLowerCase();
    if (name === "partner-application") return true;
    return /partner-apply-thanks/i.test(f.getAttribute("action") || "");
  }

  if (isPartnerApplyPath(path)) {
    document.addEventListener(
      "submit",
      function (e) {
        try {
          if (e.defaultPrevented || !isPartnerForm(e.target)) return;
          // Normal POST: the browser fires "submit" only when built-in validation passes.
          window.sessionStorage.setItem(PARTNER_FLAG, String(Date.now()));
        } catch (err) {}
      },
      false
    );
  }

  /* ---------- partner thanks page: count only after a real submit ---------- */
  function takePartnerFlag() {
    var raw = null;
    try {
      raw = window.sessionStorage.getItem(PARTNER_FLAG);
      if (raw !== null) window.sessionStorage.removeItem(PARTNER_FLAG);
    } catch (err) {
      return false;
    }
    if (!raw) return false;
    var ts = parseInt(raw, 10);
    if (!isFinite(ts)) return false;
    var age = Date.now() - ts;
    return age >= -60000 && age < PARTNER_FLAG_MAX_AGE_MS;
  }

  var thanksPaths = {
    "/partner-apply-thanks": {
      form_id: "partner-application",
      form_name: "Partner Application",
    },
    "/partners/apply-thanks": {
      form_id: "partner-application",
      form_name: "Partner Application",
    },
  };
  if (thanksPaths[path] && takePartnerFlag()) {
    // Defer slightly so the page's gtag('config') has run and gtag.js can attach
    var fireThanks = function () {
      fireLeadAndSubmit(thanksPaths[path].form_id, thanksPaths[path].form_name);
    };
    if (document.readyState === "complete") setTimeout(fireThanks, 0);
    else window.addEventListener("load", function () { setTimeout(fireThanks, 0); });
  }

  function isContactPath(p) {
    return p === "/contact-us";
  }

  /* Netlify Forms AJAX: the contact form fires "helpone:form_confirmed" only after Netlify accepted it. */
  if (isContactPath(path)) {
    document.addEventListener("helpone:form_confirmed", function (e) {
      try {
        var f = e.target;
        if (f && f.tagName === "FORM" && f.id === "h1-contact-form") fireLeadAndSubmit("contact-us", "Contact Us");
      } catch (err) {}
    }, true);
  }

  function isGivesPath(p) {
    return p === "/gives";
  }

  /* Netlify Forms AJAX: the Gives form fires "helpone:form_confirmed" only after Netlify accepted it. */
  if (isGivesPath(path)) {
    document.addEventListener("helpone:form_confirmed", function (e) {
      try {
        var f = e.target;
        if (f && f.tagName === "FORM" && f.id === "gives-form") fireLeadAndSubmit("gives-form", "HelpOne Gives");
      } catch (err) {}
    }, true);
  }

  if (isContactPath(path) && typeof window.fetch === "function") {
    var originalFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      var url = "";
      try {
        if (typeof input === "string") url = input;
        else if (input && typeof input.url === "string") url = input.url;
      } catch (e) {}
      var isFormSubmit =
        /formsubmit\.co\/ajax\/hello@helponesoftware\.com/i.test(url);
      var result = originalFetch(input, init);
      if (!isFormSubmit) return result;
      return result.then(function (response) {
        try {
          if (response && response.ok) {
            fireLeadAndSubmit("contact-us", "Contact Us");
          }
        } catch (e) {}
        return response;
      });
    };
  }

  /* ---------- start_trial_click (GA4) ---------- */
  var TRIAL_HREF_RE = /^https?:\/\/app\.helponesoftware\.com\/demo(?:[\/?#]|$)/i;

  function clean(s, max) {
    s = (s || "").replace(/\s+/g, " ").trim();
    return s.length > (max || 60) ? s.slice(0, max || 60).trim() : s;
  }

  function linkText(a) {
    return clean(a.textContent || a.getAttribute("aria-label") || "", 100);
  }

  function isTrialLink(a) {
    var href = "";
    try { href = a.href ? String(a.href) : (a.getAttribute("href") || ""); } catch (e) {}
    if (TRIAL_HREF_RE.test(href)) return true;
    var t = linkText(a).replace(/\s*(→|->)\s*$/, "").toLowerCase();
    return t === "start free trial";
  }

  function closestSafe(el, sel) {
    try { return el.closest ? el.closest(sel) : null; } catch (e) { return null; }
  }

  function headingIn(root) {
    var h = root.querySelector && root.querySelector("h1, h2, h3");
    return h ? clean(h.textContent, 60) : "";
  }

  function sectionOf(a) {
    try {
      if (closestSafe(a, ".h1mbar")) return "sticky_bar";
      if (closestSafe(a, "footer")) return "footer";
      if (closestSafe(a, "header, nav, .h1h, #h1h-drawer, .h1h-drawer")) return "header";

      var CONTAINERS = /^(SECTION|ARTICLE|ASIDE|MAIN|FORM|DIV)$/;
      var n = a.parentElement;
      while (n && n !== document.body && n.nodeType === 1) {
        var tag = n.tagName;
        if (n.id && CONTAINERS.test(tag) && !/^(__next|h1nav-drawer)$/.test(n.id)) return n.id;
        var aria = n.getAttribute && n.getAttribute("aria-label");
        if (aria && /^(SECTION|ARTICLE|ASIDE|DIV|FORM)$/.test(tag)) return clean(aria, 60);
        var dh = n.getAttribute && n.getAttribute("data-h1");
        if (dh && dh !== "cancel-line") return clean(dh, 60);
        if (tag === "SECTION" || tag === "ARTICLE") {
          var h = headingIn(n);
          if (h) return h;
        }
        n = n.parentElement;
      }
      // Fallback: nearest heading before the link.
      var hs = document.querySelectorAll("h1, h2, h3");
      var best = "";
      for (var i = 0; i < hs.length; i++) {
        if (hs[i].compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING) best = clean(hs[i].textContent, 60);
      }
      return best || "page";
    } catch (e) {
      return "";
    }
  }

  function sendTrialClick(a) {
    var payload = {
      send_to: MEASUREMENT_ID,
      page: window.location.pathname,
      section: sectionOf(a),
      link_url: a.href || a.getAttribute("href") || "",
      link_text: linkText(a),
      transport_type: "beacon",
    };
    try {
      window.dataLayer = window.dataLayer || [];
      if (typeof window.gtag === "function") {
        window.gtag("event", "start_trial_click", payload);
      } else {
        // Queue in dataLayer until gtag.js defines gtag
        window.dataLayer.push(["event", "start_trial_click", payload]);
      }
    } catch (err) {}
  }

  document.addEventListener(
    "click",
    function (e) {
      try {
        var t = e.target;
        if (t && t.nodeType !== 1) t = t.parentElement;
        var a = t && t.closest ? t.closest("a[href]") : null;
        if (!a || !isTrialLink(a)) return;
        sendTrialClick(a);
      } catch (err) {}
    },
    true
  );
})();
