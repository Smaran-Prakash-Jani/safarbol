// Optional AI parsing. Used only when the rule-based parser understands nothing in a sentence.
// Without GEMINI_API_KEY the app works fully and this returns "key not set".

const MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

export async function aiParse(text, lex) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return { error: 'key not set' };
  if (!text.trim()) return { items: [] };
  const cats = Object.keys(lex.categories).join(', ');
  const prompt = `A truck driver in India said this about money spent on the road (Hindi, English or mixed): "${text}".
Return JSON only: {"items":[{"category":one of [${cats}],"amount":integer rupees or null,"payment":"cash"|"fastag"|null}]}.
Use "other" when no category fits. Never invent amounts that were not said.`;
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0 },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) return { error: `ai error ${r.status}` };
    const j = await r.json();
    const out = JSON.parse(j.candidates?.[0]?.content?.parts?.[0]?.text || '{}');
    const items = (out.items || [])
      .filter((i) => lex.categories[i.category])
      .map((i) => ({ category: i.category, amount: Number.isFinite(i.amount) ? Math.round(i.amount) : null, payment: i.payment || null }));
    return { items, source: 'ai' };
  } catch (err) {
    return { error: 'ai unavailable' };
  }
}
