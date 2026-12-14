// זיהוי התמונה: CLIP שרץ בדפדפן של המכשיר.
import { AutoProcessor, CLIPVisionModelWithProjection, RawImage, env }
  from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5';
import { FOODS, LABELS } from './foods.js';

env.allowLocalModels = false;
export const MODEL = 'Xenova/clip-vit-base-patch32';

let loading = null;

export function loadModel(onProgress = () => {}) {
  if (loading) return loading;
  const files = {};
  const progress_callback = p => {
    if (p.status !== 'progress' || !p.total) return;
    files[p.file] = p;
    const all = Object.values(files);
    const total = all.reduce((s, f) => s + f.total, 0);
    if (total < 1e6) return; // עד שקובץ המודל הגדול מתחיל לרדת
    onProgress(all.reduce((s, f) => s + f.loaded, 0), total);
  };
  loading = (async () => {
    const [processor, model, table] = await Promise.all([
      AutoProcessor.from_pretrained(MODEL, { progress_callback }),
      CLIPVisionModelWithProjection.from_pretrained(MODEL, { dtype: 'q8', progress_callback }),
      fetch(new URL('./embeddings.json', import.meta.url)).then(r => {
        if (!r.ok) throw new Error('embeddings.json חסר');
        return r.json();
      }),
    ]);
    if (table.labels.join('|') !== LABELS.join('|'))
      throw new Error('embeddings.json לא מעודכן מול רשימת המאכלים');
    return { processor, model, vectors: table.vectors };
  })();
  loading.catch(() => { loading = null; });
  return loading;
}

export async function classify(canvas) {
  const { processor, model, vectors } = await loadModel();
  const inputs = await processor(RawImage.fromCanvas(canvas));
  const { image_embeds } = await model(inputs);
  const v = image_embeds.data;
  const norm = Math.hypot(...v);
  const sims = vectors.map(t => t.reduce((s, x, i) => s + x * v[i], 0) / norm);
  const top = Math.max(...sims);
  const exp = sims.map(s => Math.exp(100 * (s - top)));
  const sum = exp.reduce((a, b) => a + b, 0);
  return decide(sims.map((sim, i) => ({ i, sim, p: exp[i] / sum, food: FOODS[i] || null })));
}

// מתי לומר "אין מזון" או "לא בטוח". הספים כוילו בבדיקות.
export function decide(all) {
  const ranked = [...all].sort((a, b) => b.p - a.p);
  const foods = ranked.filter(r => r.food);
  const notFoodP = ranked.filter(r => !r.food).reduce((s, r) => s + r.p, 0);
  let verdict = 'sure';
  const weak = foods[0].sim < 0.245 && foods[0].p < 0.2; // שום מאכל לא ממש מתאים
  if (!ranked[0].food || notFoodP > 0.5 || weak) verdict = 'nofood';
  else if (foods[0].p < 0.6 || foods[0].sim < 0.25) verdict = 'unsure';
  return { verdict, guesses: foods.slice(0, 4), notFoodP };
}
