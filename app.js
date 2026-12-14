import { FOODS } from './foods.js';
import { searchUsda, lookupBarcode, store } from './data.js';

const $ = id => document.getElementById(id);
// טקסט מהמאגרים נכנס תמיד כטקסט ולא כ-HTML
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};

let ticket = 0; // כדי שתשובה ישנה לא תדרוס בחירה חדשה

function status(text, percent) {
  $('status').hidden = !text;
  $('statusText').textContent = text || '';
  $('progress').hidden = percent === undefined;
  if (percent !== undefined) $('progress').value = percent;
}

function toCanvas(bitmap, max) {
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const c = el('canvas', { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  c.getContext('2d').drawImage(bitmap, 0, 0, c.width, c.height);
  return c;
}

function showResult(...kids) {
  $('result').replaceChildren(...kids);
  $('result').hidden = false;
  $('result').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

// חלבון במנה: המשקל מגיע מהמשתמש, כי אי אפשר למדוד אותו מתמונה.
let grams = ''; // נשמר כשעוברים בין פריטים, ומתאפס בתמונה חדשה
function portionView(per100) {
  const out = el('p', { className: 'total' });
  const input = el('input', { type: 'number', inputMode: 'numeric', min: '1', max: '5000', value: grams, placeholder: 'גרמים' });
  input.setAttribute('aria-label', 'משקל המנה בגרמים');
  const update = () => {
    grams = input.value;
    const g = Number(grams);
    out.textContent = g > 0 && g <= 5000
      ? `${(per100 * g / 100).toFixed(1)} גרם חלבון במנה של ${g} גרם`
      : 'הזינו משקל כדי לקבל את כמות החלבון במנה';
  };
  input.oninput = update;
  const quick = el('div', { className: 'chips' }, ...[50, 100, 150, 250].map(g =>
    el('button', { type: 'button', textContent: g + ' גרם', onclick: () => { input.value = g; update(); } })));
  update();
  return el('div', { className: 'portion' },
    el('h2', { textContent: 'כמה יש במנה?' }), input, quick, out,
    el('p', { className: 'muted', textContent: 'לדיוק טוב, שקלו את המזון. משקל לפי העין נותן הערכה גסה.' }));
}

function usdaView(
food, items, chosen, title) {
  const item = items[chosen];
  const kids = [el('h2', { textContent: title })];
  if (!item) {
    kids.push(el('p', { className: 'warn', textContent: 'לא נמצא במאגר USDA פריט עם נתון חלבון. נסו חיפוש אחר.' }));
    return showResult(...kids);
  }
  kids.push(
    el('div', { className: 'big', textContent: item.protein.toFixed(1) + '%' }),
    el('p', { textContent: `כ-${item.protein.toFixed(1)} גרם חלבון ל-100 גרם` }),
  );
  kids.push(portionView(item.protein));
  if (food?.note && chosen === 0) kids.push(el('p', { className: 'warn', textContent: food.note }));
  const link = el('a', {
    href: `https://fdc.nal.usda.gov/food-details/${encodeURIComponent(item.id)}/nutrients`,
    target: '_blank', rel: 'noopener', textContent: 'צפייה בפריט במאגר',
  });
  kids.push(el('div', { className: 'source' },
    el('div', { textContent: 'מקור: USDA FoodData Central (' + item.type + ')' }),
    el('div', {}, 'הפריט: ', el('bdi', { textContent: item.name }), ` (מס׳ ${item.id})`),
    link,
  ));
  if (items.length > 1) {
    const alts = el('div', { className: 'alts' });
    items.forEach((it, i) => {
      if (i === chosen) return;
      alts.append(el('button', {
        type: 'button', textContent: `${it.name} — ${it.protein.toFixed(1)}g`,
        onclick: () => usdaView(food, items, i, title),
      }));
    });
    kids.push(el('details', {}, el('summary', { textContent: 'לא הפריט הנכון? בחרו אחר' }), alts));
  }
  kids.push(el('p', { className: 'muted', textContent: 'הערכה לפי ערכים טיפוסיים, לא מדידה של המנה שצולמה.' }));
  showResult(...kids);
}

async function showFood(food) {
  const mine = ++ticket;
  if (!food.q) {
    status('');
    return showResult(
      el('h2', { textContent: food.he }),
      el('p', { className: 'warn', textContent: 'אין במאגר פריט מתאים למאכל הזה, ולכן לא מוצג מספר. אפשר לחפש את המרכיבים בנפרד (למשל ביצה, חציל, פיתה).' }),
    );
  }
  $('result').hidden = true;
  status('מביא נתונים מ-USDA…');
  try {
    const items = await searchUsda(food.q);
    if (mine !== ticket) return;
    status('');
    usdaView(food, items, 0, food.he);
  } catch (e) {
    if (mine !== ticket) return;
    status(e.message);
  }
}

async function showFreeSearch(text) {
  const mine = ++ticket;
  $('result').hidden = true;
  status('מחפש ב-USDA…');
  try {
    const items = await searchUsda(text);
    if (mine !== ticket) return;
    status('');
    usdaView(null, items, 0, text);
  } catch (e) {
    if (mine !== ticket) return;
    status(e.message);
  }
}

function chip(food, label, group) {
  const b = el('button', { type: 'button', textContent: label });
  b.onclick = () => {
    group.querySelectorAll('button').forEach(x => x.removeAttribute('aria-pressed'));
    b.setAttribute('aria-pressed', 'true');
    showFood(food);
  };
  return b;
}

function showGuesses({ verdict, guesses }) {
  const box = $('chips');
  box.replaceChildren();
  $('guesses').hidden = false;
  const titles = {
    sure: ['זה נראה כמו: ' + guesses[0].food.he, 'לא נכון? בחרו אפשרות אחרת או חפשו למטה.'],
    unsure: ['לא בטוח מה זה', 'אלה הניחושים. בחרו את הנכון, או חפשו ידנית. לא אציג מספר לפני שתבחרו.'],
    nofood: ['לא זיהיתי מזון בתמונה', 'אם יש כאן מזון, צלמו מקרוב ובאור טוב, או חפשו ידנית.'],
  };
  [$('guessTitle').textContent, $('guessNote').textContent] = titles[verdict];
  if (verdict === 'nofood') return;
  guesses.forEach(g => box.append(chip(g.food, `${g.food.he} · ${Math.round(g.p * 100)}%`, box)));
  if (verdict === 'sure') box.firstChild.click();
}

async function onFoodPhoto(file) {
  grams = '';
  const mine = ++ticket;
  $('guesses').hidden = true;
  $('result').hidden = true;
  try {
    status('פותח את התמונה…');
    const canvas = toCanvas(await createImageBitmap(file), 768);
    $('preview').src = canvas.toDataURL('image/jpeg', 0.85);
    $('preview').hidden = false;
    status('טוען את מודל הזיהוי… (בפעם הראשונה יורדים כ-90MB, עדיף ב-Wi-Fi)');
    const vision = await import('./vision.js');
    await vision.loadModel((loaded, total) => {
      if (mine === ticket)
        status(`מוריד את מודל הזיהוי: ${(loaded / 1e6).toFixed(0)} מתוך ${(total / 1e6).toFixed(0)}MB`, 100 * loaded / total);
    });
    if (mine !== ticket) return;
    status('מזהה…');
    const result = await vision.classify(canvas);
    if (mine !== ticket) return;
    status('');
    showGuesses(result);
  } catch (e) {
    console.error(e);
    if (mine === ticket)
      status('הזיהוי נכשל: ' + e.message + '. אפשר לנסות שוב או לחפש ידנית למטה.');
  }
}

async function readBarcode(canvas) {
  const formats = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
  if ('BarcodeDetector' in window) {
    try {
      const found = await new BarcodeDetector({ formats }).detect(canvas);
      if (found.length) return found[0].rawValue;
    } catch { /* ממשיכים לספרייה החלופית */ }
  }
  const { BrowserMultiFormatReader } = await import('https://cdn.jsdelivr.net/npm/@zxing/browser@0.1.5/+esm');
  try {
    return new BrowserMultiFormatReader().decodeFromCanvas(canvas).getText();
  } catch {
    return null;
  }
}

async function showProduct(code) {
  grams = '';
  const mine = ++ticket;
  $('guesses').hidden = true;
  $('result').hidden = true;
  if (!/^\d{8,14}$/.test(code)) return status('מספר ברקוד הוא 8 עד 14 ספרות.');
  status('מחפש ב-Open Food Facts…');
  try {
    const p = await lookupBarcode(code);
    if (mine !== ticket) return;
    status('');
    if (!p.found)
      return showResult(el('h2', { textContent: 'המוצר לא נמצא' }),
        el('p', { textContent: `ברקוד ${code} לא קיים ב-Open Food Facts. אפשר לחפש ידנית לפי סוג המזון.` }));
    const link = el('a', {
      href: 'https://world.openfoodfacts.org/product/' + code,
      target: '_blank', rel: 'noopener', textContent: 'צפייה בדף המוצר',
    });
    const kids = [el('h2', { textContent: p.brand ? `${p.name} · ${p.brand}` : p.name })];
    if (p.protein === null)
      kids.push(el('p', { className: 'warn', textContent: 'המוצר קיים במאגר, אבל לא הוזן לו ערך חלבון. בדקו על האריזה.' }));
    else
      kids.push(el('div', { className: 'big', textContent: p.protein.toFixed(1) + '%' }),
        el('p', { textContent: `כ-${p.protein.toFixed(1)} גרם חלבון ל-100 גרם` }),
        portionView(p.protein));
    kids.push(el('div', { className: 'source' },
      el('div', { textContent: 'מקור: Open Food Facts (נתונים שמשתמשים הזינו)' }),
      el('div', { textContent: 'ברקוד: ' + code }), link));
    kids.push(el('p', { className: 'muted', textContent: 'כדאי לאמת מול התווית שעל האריזה.' }));
    showResult(...kids);
  } catch (e) {
    if (mine === ticket) status(e.message);
  }
}

async function onBarcodePhoto(file) {
  const mine = ++ticket;
  $('guesses').hidden = true;
  $('result').hidden = true;
  status('קורא את הברקוד…');
  try {
    const canvas = toCanvas(await createImageBitmap(file), 1600);
    $('preview').src = canvas.toDataURL('image/jpeg', 0.85);
    $('preview').hidden = false;
    const code = await readBarcode(canvas);
    if (mine !== ticket) return;
    if (!code) return status('לא הצלחתי לקרוא ברקוד. צלמו ישר ומקרוב, או הקלידו את המספר.');
    $('barcodeNum').value = code;
    showProduct(code);
  } catch (e) {
    console.error(e);
    if (mine === ticket) status('קריאת הברקוד נכשלה. אפשר להקליד את המספר.');
  }
}

const norm = s => s.replace(/[׳'"״]/g, '').trim().toLowerCase();

$('searchForm').onsubmit = e => {
  e.preventDefault();
  const text = $('searchInput').value.trim();
  const box = $('searchResults');
  box.replaceChildren();
  if (!text) return;
  const t = norm(text);
  const hits = FOODS.filter(f => [f.he, f.syn, f.clip].some(s => norm(s).includes(t))).slice(0, 8);
  hits.forEach(f => box.append(chip(f, f.he, box)));
  if (/^[\x20-\x7e]+$/.test(text)) {
    showFreeSearch(text);
  } else if (hits.length === 1) {
    box.firstChild.click();
  } else if (!hits.length) {
    box.append(el('p', { className: 'muted', textContent: 'לא נמצא ברשימה בעברית. נסו מילה אחרת, או הקלידו באנגלית כדי לחפש בכל מאגר USDA.' }));
  }
};

for (const [id, handler] of [['camera', onFoodPhoto], ['gallery', onFoodPhoto], ['barcodePhoto', onBarcodePhoto]]) {
  $(id).onchange = e => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) handler(file);
  };
}

$('barcodeForm').onsubmit = e => {
  e.preventDefault();
  showProduct($('barcodeNum').value.replace(/\s/g, ''));
};

$('settingsBtn').onclick = () => {
  $('settings').hidden = !$('settings').hidden;
  $('apiKey').value = store.get('apiKey') || '';
  $('settingsMsg').textContent = '';
};
$('settingsBack').onclick = () => {
  $('settings').hidden = true;
  window.scrollTo({ top: 0 });
};
$('saveKey').onclick = () => {
  const key = $('apiKey').value.trim();
  key ? store.set('apiKey', key) : store.remove('apiKey');
  $('settingsMsg').textContent = key ? 'המפתח נשמר במכשיר.' : 'המפתח הוסר. משתמשים ב-DEMO_KEY.';
};
$('clearCache').onclick = () => {
  store.clearCache();
  $('settingsMsg').textContent = 'המטמון נוקה.';
};
