// ===== KESF CATALOG CLIENT =====
// Hydrates public places/cities/categories from the API, keeping js/data.js as
// a local seed fallback when the backend is not reachable.

const CATALOG = (() => {
  const KEY = 'kesf_catalog_cache';

  function replaceObject(target, next) {
    if (!target || !next) return;
    Object.keys(target).forEach(k => delete target[k]);
    Object.assign(target, next);
  }

  function replaceArray(target, next) {
    if (!Array.isArray(target) || !Array.isArray(next)) return;
    target.splice(0, target.length, ...next);
  }

  function applyCatalog(payload) {
    if (!payload) return false;
    replaceObject(PLACES_DATA, payload.placesData);
    replaceArray(CATEGORIES, payload.categories);
    replaceArray(CITIES, payload.cities);
    replaceArray(WEEK_DAYS, payload.weekDays);
    replaceArray(SEED_REVIEWS, payload.seedReviews);
    window.KESF_CATALOG_READY = true;
    return true;
  }

  function loadCachedCatalog() {
    try {
      const cached = JSON.parse(localStorage.getItem(KEY) || 'null');
      return applyCatalog(cached);
    } catch(e) {
      return false;
    }
  }

  async function hydrate() {
    loadCachedCatalog();
    if (typeof KESF_API === 'undefined') return { offline: true };
    try {
      const payload = await KESF_API.request('/catalog');
      localStorage.setItem(KEY, JSON.stringify(payload));
      applyCatalog(payload);
      return { success: true, source: 'api' };
    } catch(e) {
      return { offline: true, error: e.message };
    }
  }

  return { hydrate, applyCatalog, loadCachedCatalog };
})();
