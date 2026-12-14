// שליפת נתונים מ-USDA FoodData Central ומ-Open Food Facts, עם מטמון במכשיר.
const USDA = 'https://api.nal.usda.gov/fdc/v1/foods/search';
const DAY = 24 * 3600 * 1000;

export const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* אין מקום או אחסון חסום */ } },
  remove(k) { try { localStorage.removeItem(k); } catch { /* אחסון חסום */ } },
  clearCache() {
    try {
      Object.keys(localStorage).filter(k => k.startsWith('usda:') || k.startsWith('off:'))
        .forEach(k => localStorage.removeItem(k));
    } catch { /* אחסון חסום */ }
  },
};

async function cached(key, maxAge, load) {
  const hit = store.get(key);
  if (hit && Date.now() - hit.t < maxAge) return hit.v;
  try {
    const v = await load();
    store.set(key, { t: Date.now(), v });
    return v;
  } catch (e) {
    if (hit) return hit.v; // עדיף נתון ישן מהמאגר מאשר כלום
    throw e;
  }
}

// דירוג התוצאות: קודם התאמה מדויקת לפריט שביקשנו, אחרת הכי הרבה מילים משותפות.
export function rank(query, items) {
  const words = s => s.toLowerCase().split(/[^a-z0-9%]+/).filter(Boolean);
  const want = words(query);
  const score = it => {
    if (it.name.toLowerCase() === query.toLowerCase()) return 1000;
    const have = words(it.name);
    const same = w => have.includes(w) || have.includes(w + 's') || have.includes(w.replace(/s$/, ''));
    let s = want.filter(same).length * 10 - have.length;
    if (have[0] && want[0] && have[0].replace(/s$/, '') === want[0].replace(/s$/, '')) s += 15;
    return s;
  };
  return [...items].sort((a, b) => score(b) - score(a));
}

// ערכי המאכלים שברשימה נמצאים בתוך האפליקציה (נבנים ב-dev/build-nutrition.html),
// כך שהם לא תלויים במפתח או במכסה. רק חיפוש חופשי פונה ל-USDA.
let table = null;
async function bundled(query) {
  table ||= fetch(new URL('./nutrition.json', import.meta.url))
    .then(r => (r.ok ? r.json() : Promise.reject(new Error('nutrition.json'))));
  try {
    return (await table)[query] || null;
  } catch {
    table = null; // ננסה שוב בפעם הבאה; בינתיים פונים ל-USDA
    return null;
  }
}

export async function searchUsda(query) {
  return (await bundled(query)) || cached('usda:' + query.toLowerCase(), 90 * DAY, async () => {
    const key = store.get('apiKey') || 'DEMO_KEY';
    // בקשת GET פשוטה, בלי כותרות מיוחדות: USDA חוסם מהדפדפן בקשות עם כותרת X-Api-Key.
    // מנוע החיפוש מחזיר שגיאה 400 על תווים כמו / וסוגריים, ולכן הם מוסרים מהשאילתה.
    const clean = query.replace(/[\/\\()\[\]"':!^~*?{}]/g, ' ');
    const url = `${USDA}?api_key=${encodeURIComponent(key)}&query=${encodeURIComponent(clean)}&pageSize=50` +
      '&dataType=SR%20Legacy,Foundation,Survey%20%28FNDDS%29';
    let res;
    try {
      res = await fetch(url);
    } catch {
      throw new Error('אין חיבור למאגר USDA. בדקו את האינטרנט ונסו שוב.');
    }
    if (res.status === 429) throw new Error('נגמרה מכסת הבקשות ל-USDA. הזינו מפתח חינמי בהגדרות, או נסו שוב מחר.');
    if (res.status === 403) throw new Error('מפתח ה-API נדחה. בדקו אותו בהגדרות.');
    if (!res.ok) throw new Error('שגיאה ממאגר USDA (' + res.status + ')');
    const json = await res.json();
    const items = (json.foods || []).map(f => {
      const n = (f.foodNutrients || []).find(x => x.nutrientId === 1003 || x.nutrientNumber === '203');
      return n && typeof n.value === 'number'
        ? { id: f.fdcId, name: f.description, type: f.dataType, protein: n.value }
        : null;
    }).filter(Boolean);
    return rank(query, items).slice(0, 8);
  });
}

export function lookupBarcode(code) {
  return cached('off:' + code, 7 * DAY, async () => {
    let res;
    try {
      res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,product_name_he,brands,nutriments`);
    } catch {
      throw new Error('אין חיבור ל-Open Food Facts. נסו שוב.');
    }
    if (res.status === 404) return { found: false };
    if (!res.ok) throw new Error('שגיאה מ-Open Food Facts (' + res.status + ')');
    const json = await res.json();
    if (json.status !== 1) return { found: false };
    const p = json.product || {};
    const protein = Number.parseFloat(p.nutriments?.proteins_100g);
    return {
      found: true,
      name: p.product_name_he || p.product_name || 'מוצר ללא שם',
      brand: p.brands || '',
      protein: Number.isFinite(protein) ? protein : null,
    };
  });
}
