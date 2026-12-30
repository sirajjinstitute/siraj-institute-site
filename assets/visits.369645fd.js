/* Vercel Web Analytics: counts page views without cookies (owner decision 2026-12-31).
 *
 * Runs for every visitor whatever they choose on the cookie bar: it stores nothing in the
 * browser and never touches the Google tag, its consent state or the ad pixels.
 * Only the page path is sent. Query strings and #fragments are dropped here, because they
 * can carry ad click ids. An arrival from a Google ad is counted under /google-ad/<path>,
 * a fixed yes/no marker (no such page exists), since the free plan has no campaign report.
 * The rule is registered before Vercel's script is requested, so no view can skip it.
 */
(function (w, d) {
  var AD_CLICK = /[?&](gclid|gbraid|wbraid|gad_source)=/;
  var OWN_SITE = /^https?:\/\/([a-z0-9-]+\.)*suqyainstitute\.com([:\/]|$)/i;

  w.va = w.va || function () { (w.vaq = w.vaq || []).push(arguments); };
  w.va('beforeSend', function (event) {
    try {
      var url = new URL(event.url);
      /* Google's tag repeats the click id on links inside the site: only the arrival counts. */
      var fromAd = AD_CLICK.test(url.search) && !OWN_SITE.test(d.referrer);
      return { type: event.type, url: url.origin + (fromAd ? '/google-ad' : '') + url.pathname };
    } catch (e) {
      return null; /* unreadable address: send nothing rather than something unchecked */
    }
  });

  var s = d.createElement('script');
  s.defer = true;
  s.src = '/_vercel/insights/script.js';
  d.head.appendChild(s);
})(window, document);
