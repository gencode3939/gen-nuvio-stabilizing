/**
 * OpenRouter AI Agent Modülü
 * Modeli sistem otomatik seçer (hızlı & güvenilir fallback zinciri).
 */

const AUTO_MODELS = [
  'google/gemini-2.0-flash-001',
  'openai/gpt-4o-mini',
  'meta-llama/llama-3.3-70b-instruct:free'
];

class OpenRouterAgent {
  constructor(apiKey = process.env.OPENROUTER_API_KEY || '') {
    this.apiKey = apiKey;
    this.activeModel = AUTO_MODELS[0];
  }

  setApiKey(key) {
    this.apiKey = (key || '').trim();
  }

  hasApiKey() {
    return Boolean(this.apiKey && this.apiKey.length > 10);
  }

  async chat(messages, { temperature = 0.1, maxTokens = 500 } = {}) {
    if (!this.hasApiKey()) {
      throw new Error('OPENROUTER_API_KEY tanımlı değil.');
    }

    let lastError = null;
    for (const model of AUTO_MODELS) {
      try {
        const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${this.apiKey}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': 'https://nuvio-stabilizer.local',
            'X-Title': 'Nuvio AI Stabilizer'
          },
          body: JSON.stringify({
            model,
            messages,
            temperature,
            max_tokens: maxTokens
          }),
          signal: AbortSignal.timeout(15000)
        });

        if (!res.ok) {
          const errText = await res.text();
          lastError = new Error(`OpenRouter (${model}) HTTP ${res.status}: ${errText}`);
          continue;
        }

        const data = await res.json();
        const content = data?.choices?.[0]?.message?.content;
        if (content) {
          this.activeModel = model;
          return { content, model };
        }
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError || new Error('OpenRouter modelleri yanıt vermedi.');
  }

  /**
   * Yandex arama sonuçlarından sitenin en güncel domainini AI ile seçer.
   */
  async analyzeSearchResults(siteName, oldUrl, searchResults) {
    if (!searchResults || searchResults.length === 0) {
      return { newUrl: null, confidence: 0, reason: 'Arama sonucu bulunamadı', model: 'none' };
    }

    if (!this.hasApiKey()) {
      // API Key yoksa akıllı heuristik fallback
      const best = searchResults[0];
      return {
        newUrl: best.url,
        confidence: 0.65,
        reason: 'OpenRouter API Key girilmediği için ilk eşleşen Yandex sonucu seçildi (Heuristik).',
        model: 'heuristic-fallback'
      };
    }

    const prompt = `Sen bir Türkiye yayın/dizi/film sitesi domain takip uzmanısın.
Eski/erişilemeyen site: ${siteName} (${oldUrl})
Yandex arama sonuçları:
${searchResults.map((r, i) => `${i + 1}. Başlık: ${r.title}\n   URL: ${r.url}\n   Özet: ${r.snippet}`).join('\n')}

Görevin: Bu sonuçlar arasından "${siteName}" sitesinin en güncel, sahte/reklam olmayan, doğrudan yeni domainini seçmek.
Sadece şu JSON formatında yanıt ver, başka hiçbir metin ekleme:
{"newUrl": "https://...", "confidence": 0.95, "reason": "kısa açıklama"}`;

    try {
      const { content, model } = await this.chat([
        { role: 'system', content: 'Sadece geçerli JSON döndür.' },
        { role: 'user', content: prompt }
      ]);

      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        return { ...parsed, model };
      }
    } catch (err) {
      // AI hatasında heuristik fallback
      const best = searchResults[0];
      return {
        newUrl: best.url,
        confidence: 0.6,
        reason: `AI hatası (${err.message}), heuristik seçildi.`,
        model: 'heuristic-fallback'
      };
    }

    return {
      newUrl: searchResults[0].url,
      confidence: 0.6,
      reason: 'JSON ayrıştırılamadı, ilk sonuç seçildi.',
      model: 'heuristic-fallback'
    };
  }
}

module.exports = { OpenRouterAgent, AUTO_MODELS };
