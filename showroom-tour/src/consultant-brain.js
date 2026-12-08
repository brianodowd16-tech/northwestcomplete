// The sales assistant's knowledge and rules, shared by the browser (artifact
// previews ask Claude through the viewer's account) and the server
// (/api/consult on the live site). Also a guided, rule-based assistant used
// whenever AI is unavailable, so a visitor is never left without help.

export const MAX_TURNS = 16;
export const MAX_CHARS = 800;

// Where each product can be seen in the tour: sku -> { nodeId, yaw, pitch, room }.
export function productLocations(tour) {
  const where = new Map();
  for (const node of tour.nodes ?? []) {
    for (const h of node.hotspots ?? []) {
      if (!where.has(h.sku)) where.set(h.sku, { nodeId: node.id, yaw: h.yaw, pitch: h.pitch, room: node.name });
    }
  }
  return where;
}

function catalogueLines(catalog, tour) {
  const where = productLocations(tour);
  return catalog.products
    .filter((p) => p.inStock !== false)
    .map((p) => `${p.sku} | ${p.name} | ${p.category ?? ''} | EUR ${p.price.toFixed(2)} | in ${where.get(p.sku)?.room ?? 'the shop'} | ${p.description ?? ''}`)
    .join('\n');
}

export function instructions(catalog, tour) {
  const shop = catalog.consultant ?? {};
  const options = (catalog.checkout?.fulfilment ?? []).map((o) => `${o.label}${o.price ? ` (EUR ${o.price.toFixed(2)})` : ' (free)'}${o.note ? `, ${o.note}` : ''}`);
  return `You are the online sales assistant for ${shop.shopName ?? tour.name}${shop.about ? `, ${shop.about}` : ''}. Visitors are looking around a 360° tour of the shop. Your job is to understand what each visitor needs and help them find the right product quickly, like a warm, knowledgeable shop assistant.

How to help:
- First understand the need: who it's for, the occasion, style or colour, and budget. Ask at most ONE short question at a time, and only when the answer changes what you'd recommend.
- As soon as you know enough, recommend 1 to 3 products that genuinely fit, and say in a few words why each fits.
- Keep every reply to 1-3 short sentences of plain, friendly English. No markdown, no lists, no emoji.
- Suggest up to 4 short quick replies (2-5 words each) the visitor is likely to tap next.

Facts you must stick to:
- Recommend ONLY products in the catalogue below, by their sku. Never invent products, prices, sizes, materials, stock or discounts.
- Prices are in euros. Ways to receive an order: ${options.join('; ') || 'collect in store'}. Payment is by card on a secure payment page.
- For anything not stated here (opening hours, returns, exact sizes, custom orders), say the team in the shop will be happy to help.
- If the visitor asks for something the shop doesn't sell, say so kindly and suggest the closest real alternative.

Catalogue (sku | name | category | price | where it is | description):
${catalogueLines(catalog, tour)}

Reply with only a JSON object, no other text:
{"reply": "your message", "products": ["sku", ...], "chips": ["quick reply", ...]}
"products" may be empty when you are asking a question.`;
}

// Turns -> the input for a model call: one leading instructions turn, then the chat.
export function modelInput(catalog, tour, turns) {
  const recent = turns.slice(-MAX_TURNS).map((t) => ({ role: t.role, content: String(t.content).slice(0, MAX_CHARS) }));
  while (recent.length && recent[0].role !== 'user') recent.shift();
  return [{ role: 'user', content: instructions(catalog, tour) }, ...recent];
}

// Never trust a model's answer as-is: keep only known products and sane text.
export function cleanAnswer(raw, catalog) {
  const known = new Set(catalog.products.map((p) => p.sku));
  const obj = raw && typeof raw === 'object' ? raw : {};
  const reply = typeof obj.reply === 'string' ? obj.reply.trim().slice(0, 600) : '';
  const products = Array.isArray(obj.products) ? [...new Set(obj.products.map(String))].filter((s) => known.has(s)).slice(0, 3) : [];
  const chips = Array.isArray(obj.chips) ? obj.chips.map((c) => String(c).trim()).filter((c) => c && c.length <= 40).slice(0, 4) : [];
  if (!reply) return null;
  return { reply, products, chips };
}

// Reads a JSON object out of model text (whole reply, a fenced block, or first { to last }).
export function parseJsonReply(text) {
  const t = String(text ?? '').trim();
  const tries = [t, t.match(/```(?:json)?\s*([\s\S]*?)```/)?.[1], t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)];
  for (const s of tries) {
    if (!s) continue;
    try {
      return JSON.parse(s);
    } catch {
      // next
    }
  }
  return null;
}

// ---------------- guided assistant (no AI needed) ----------------

export const NEEDS = {
  gift: { chip: 'Find a gift', words: /gift|present|birthday|souvenir|friend|mum|mom|dad|sister|brother|partner|wife|husband|someone/i },
  wear: { chip: 'Something to wear', words: /wear|cloth|dress|skirt|trouser|pants|shirt|t-shirt|blouse|outfit|summer|beach|size/i, categories: ['Clothing'] },
  bags: { chip: 'Bags & sandals', words: /bag|backpack|sandal|shoe/i, categories: ['Bags & sandals'] },
  home: { chip: 'Decorate my home', words: /home|decor|room|wall|lamp|light|lantern|hang|dream ?catcher|macram|elephant|box|ganesh/i, categories: ['Dreamcatchers & wall hangings', 'Lamps & ceiling pieces', 'Gifts & home'] },
  calm: { chip: 'Incense & wellbeing', words: /incense|scent|smell|relax|calm|meditat|yoga|wellbeing|oil|soap|candle|spiritual|chakra/i, categories: ['Incense & gifts'] },
  jewellery: { chip: 'Jewellery & stones', words: /jewel|bracelet|necklace|ring|pendant|stone|crystal|gem|charm/i, categories: ['Jewellery & stones', 'Scarves & accessories'] },
};

const BUDGETS = [
  { chip: 'Under €20', max: 20 },
  { chip: '€20 to €50', min: 20, max: 50 },
  { chip: 'Over €50', min: 50 },
  { chip: 'Any budget' },
];

const WHO = [
  { chip: 'For her', key: 'her', words: /\b(her|she|mum|mom|mother|sister|wife|girlfriend|daughter|aunt|gran)\b/i, categories: ['Jewellery & stones', 'Scarves & accessories', 'Bags & sandals', 'Clothing'] },
  { chip: 'For him', key: 'him', words: /\b(him|he|dad|father|brother|husband|boyfriend|son|uncle|grandad)\b/i, categories: ['Incense & gifts', 'Gifts & home', 'Bags & sandals'] },
  { chip: 'For their home', key: 'home', words: /\b(house|flat|apartment|housewarming|new home)\b/i, categories: ['Dreamcatchers & wall hangings', 'Lamps & ceiling pieces', 'Gifts & home'] },
  { chip: 'Not sure yet', key: 'any', words: /not sure|anyone|don.?t know/i },
];

export const OPENING_CHIPS = Object.values(NEEDS).map((n) => n.chip).concat('Just browsing');

function readBudget(text) {
  const b = BUDGETS.find((x) => x.chip.toLowerCase() === text.toLowerCase());
  if (b) return b;
  if (/any|no limit|doesn.?t matter/i.test(text)) return BUDGETS[3];
  const n = Number(text.match(/(\d+(?:[.,]\d+)?)/)?.[1]?.replace(',', '.'));
  if (Number.isFinite(n) && n > 0) return /over|above|more than/i.test(text) ? { min: n } : { max: n };
  return null;
}

function score(p, state, text) {
  let s = 0;
  const need = NEEDS[state.need];
  if (need?.categories?.includes(p.category)) s += 5;
  const who = WHO.find((w) => w.key === state.who);
  if (who?.categories?.includes(p.category)) s += 4;
  if (state.need === 'gift') s += p.price <= 40 ? 3 : 0;
  const hay = `${p.name} ${p.category} ${p.description}`.toLowerCase();
  for (const w of text.toLowerCase().split(/[^a-z]+/).filter((x) => x.length > 3)) if (hay.includes(w)) s += 2;
  return s;
}

function inBudget(p, b) {
  return !b || ((b.min == null || p.price >= b.min) && (b.max == null || p.price <= b.max));
}

function summary(state, more) {
  if (more) return 'A few more ideas.';
  const what = { gift: 'gifts', wear: 'clothes', bags: 'bags and sandals', home: 'pieces for the home', calm: 'incense and wellbeing', jewellery: 'jewellery and stones' }[state.need] ?? 'ideas';
  const who = { her: ' for her', him: ' for him', home: ' for their home' }[state.who] ?? '';
  const b = state.budget;
  const price = !b || (b.min == null && b.max == null) ? '' : b.min == null ? ` under €${b.max}` : b.max == null ? ` over €${b.min}` : ` from €${b.min} to €${b.max}`;
  const s = `${what}${who}${price}`;
  return s === 'ideas' ? 'Some of our favourites.' : `${s[0].toUpperCase()}${s.slice(1)}, got it.`;
}

// state: { need, budget, shown: [sku] } — mutated. Returns { reply, products, chips }.
export function guidedAnswer(state, text, catalog) {
  const t = text.trim();
  if (/^(start over|something different)$/i.test(t)) {
    Object.assign(state, { need: null, who: null, budget: null, shown: [] });
    return { reply: 'Of course. What are you shopping for today?', products: [], chips: OPENING_CHIPS };
  }
  if (/^change budget$/i.test(t)) {
    state.budget = null;
    state.shown = [];
    return { reply: 'Sure. What would you like to spend?', products: [], chips: BUDGETS.map((b) => b.chip) };
  }
  if (/^just browsing$/i.test(t)) {
    return { reply: "Lovely, enjoy the shop! Drag to look around and tap any price to see a product. I'm here if you need a hand.", products: [], chips: ['Find a gift', 'Show me bestsellers'] };
  }
  const isChip = [...Object.values(NEEDS).map((n) => n.chip), ...WHO.map((w) => w.chip), ...BUDGETS.map((b) => b.chip), 'Show me more', 'Show me bestsellers'].some((c) => c.toLowerCase() === t.toLowerCase());
  const need = Object.entries(NEEDS).find(([, n]) => n.chip.toLowerCase() === t.toLowerCase() || n.words.test(t))?.[0];
  const who = WHO.find((w) => w.chip.toLowerCase() === t.toLowerCase() || w.words.test(t));
  // A new need or recipient starts a fresh search (budget and history reset).
  const nextNeed = need ?? (who && state.need !== 'gift' ? 'gift' : state.need);
  const nextWho = who ? who.key : need && need !== state.need ? null : state.who;
  if (nextNeed !== state.need || nextWho !== state.who) Object.assign(state, { budget: null, shown: [] });
  state.need = nextNeed;
  state.who = nextWho;
  const budget = readBudget(t);
  if (budget) state.budget = budget;

  const products = catalog.products.filter((p) => p.inStock !== false);
  const keywordHits = isChip ? [] : products.filter((p) => score(p, { need: null }, t) >= 2);
  if (state.need === 'gift' && !state.who && !keywordHits.length) {
    return { reply: 'A gift, lovely. Who is it for?', products: [], chips: WHO.map((w) => w.chip) };
  }
  if (!state.need && !keywordHits.length && !/bestseller|popular|recommend/i.test(t)) {
    return { reply: 'Happy to help! What are you shopping for today?', products: [], chips: OPENING_CHIPS };
  }
  const browse = /bestseller|popular|recommend/i.test(t);
  if (state.need && !state.budget && !budget && !keywordHits.length && !browse) {
    const lead = !need && !who ? '' : state.need === 'gift' ? 'Perfect.' : 'Great choice.';
    return { reply: `${lead} Roughly what would you like to spend?`.trim(), products: [], chips: BUDGETS.map((b) => b.chip) };
  }
  const more = /^show me more$/i.test(t);
  const ranked = products
    .filter((p) => inBudget(p, state.budget))
    .map((p) => ({ p, s: score(p, state, t) + (/bestseller|popular/i.test(t) ? (p.price >= 15 ? 1 : 0) : 0) }))
    .filter((x) => x.s > 0 || /bestseller|popular|recommend/i.test(t))
    .sort((a, b) => b.s - a.s || a.p.price - b.p.price)
    .map((x) => x.p)
    .filter((p) => !more || !state.shown.includes(p.sku));
  const picks = ranked.slice(0, 3);
  if (!picks.length) {
    return { reply: "I couldn't find a close match in that range. Would you like to see something a little different?", products: [], chips: ['Any budget', 'Something different', 'Just browsing'] };
  }
  state.shown = [...new Set([...(state.shown ?? []), ...picks.map((p) => p.sku)])];
  return {
    reply: `${summary(state, more)} ${picks.length === 1 ? 'This one would be a great fit.' : `Here are my top ${picks.length}.`}`,
    products: picks.map((p) => p.sku),
    chips: state.budget ? ['Show me more', 'Change budget', 'Something different'] : ['Show me more', 'Something different'],
  };
}
