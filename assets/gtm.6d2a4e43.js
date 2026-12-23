/* Google Tag Manager container GTM-5R4TC6F4 (owner request, 2026-12-03).
 * The site's CSP forbids inline scripts, so the standard GTM bootstrap lives
 * here as a hashed asset. Marketing pages only: never on /apply or the
 * portals (served by the app), so no GTM tag can read the family form.
 * Google Analytics stays in analytics.*.js; do not add a GA4 tag for
 * G-VJNWTGML5Y inside the container, or page views double.
 * Owner 2026-12-23: the container loads only after the visitor pressed Accept
 * (stored choice, or the suqya:consent-granted event of analytics.*.js).
 */
(function (w, d, id) {
  var loaded = false;
  function load() {
    if (loaded) return;
    loaded = true;
    w.dataLayer = w.dataLayer || [];
    w.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });
    var s = d.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtm.js?id=' + id;
    (d.head || d.documentElement).appendChild(s);
  }
  var choice = null;
  try { choice = w.localStorage.getItem('suqya-analytics-consent'); } catch (e) { /* storage blocked */ }
  if (choice === 'granted') load();
  else w.addEventListener('suqya:consent-granted', load, { once: true });
})(window, document, 'GTM-5R4TC6F4');
