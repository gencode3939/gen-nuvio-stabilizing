const cheerio = require('cheerio');

const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
  'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7'
};

/**
 * Hedef sitenin erişilebilirliğini ve yanıt süresini ölçer.
 */
async function checkSiteHealth(url, timeoutMs = 6000) {
  const start = Date.now();
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: BROWSER_HEADERS,
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs)
    });
    const latencyMs = Date.now() - start;
    const finalUrl = res.url || url;
    const ok = res.status >= 200 && res.status < 400;
    return { ok, status: res.status, latencyMs, finalUrl };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      latencyMs: Date.now() - start,
      finalUrl: url,
      error: err.message
    };
  }
}

/**
 * Arka plan tarayıcısı ile Yandex üzerinden güncel domain araması yapar.
 */
async function searchYandex(query) {
  const encoded = encodeURIComponent(query);
  const endpoints = [
    `https://yandex.com.tr/search/?text=${encoded}&lr=11508`,
    `https://yandex.com/search/?text=${encoded}`
  ];

  for (const searchUrl of endpoints) {
    try {
      const res = await fetch(searchUrl, {
        headers: BROWSER_HEADERS,
        signal: AbortSignal.timeout(10000)
      });
      if (!res.ok) continue;

      const html = await res.text();
      const $ = cheerio.load(html);
      const results = [];

      // Yandex organik sonuç seçicileri
      $('li.serp-item, div.organic').each((_, el) => {
        const linkEl = $(el).find('a.OrganicTitle-Link, a.Link, h2 a').first();
        const href = linkEl.attr('href');
        const title = linkEl.text().trim();
        const snippet = $(el).find('.OrganicText, .ExtendedText-Full, .text-container').text().trim();

        if (href && href.startsWith('http') && !href.includes('yandex.')) {
          try {
            const u = new URL(href);
            results.push({
              title: title || u.hostname,
              url: `${u.protocol}//${u.hostname}`,
              fullUrl: href,
              snippet: snippet.slice(0, 200)
            });
          } catch {}
        }
      });

      if (results.length > 0) {
        // Tekrarlayan domainleri temizle
        const unique = [];
        const seen = new Set();
        for (const r of results) {
          if (!seen.has(r.url)) {
            seen.add(r.url);
            unique.push(r);
          }
        }
        return unique.slice(0, 8);
      }
    } catch {
      // Sonraki endpoint'i dene
    }
  }

  return [];
}

/**
 * Bir siteyi kontrol eder, kapalıysa Yandex + OpenRouter AI ile yeni domaini bulur ve doğrular.
 */
async function resolveLatestDomain(siteKey, siteName, currentUrl, aiAgent, onLog = () => {}) {
  onLog(`🔍 [${siteName}] Mevcut adres kontrol ediliyor: ${currentUrl}`);
  const health = await checkSiteHealth(currentUrl);

  if (health.ok) {
    onLog(`✅ [${siteName}] Site aktif (${health.status}, ${health.latencyMs}ms)`);
    return {
      updated: health.finalUrl !== currentUrl,
      url: health.finalUrl,
      status: 'active',
      latencyMs: health.latencyMs,
      reason: 'Mevcut adres çalışıyor'
    };
  }

  onLog(`⚠️ [${siteName}] Erişim sorunu (${health.error || 'HTTP ' + health.status}). Arka plan tarayıcısı Yandex'e gidiyor...`);
  const query = `${siteName} güncel giriş adresi`;
  const searchResults = await searchYandex(query);

  if (searchResults.length === 0) {
    onLog(`❌ [${siteName}] Yandex'ten sonuç alınamadı.`);
    return {
      updated: false,
      url: currentUrl,
      status: 'unreachable',
      latencyMs: health.latencyMs,
      reason: 'Yandex araması sonuç döndürmedi'
    };
  }

  onLog(`🤖 [${siteName}] Yandex'ten ${searchResults.length} aday bulundu. OpenRouter AI analiz ediyor...`);
  const aiResult = await aiAgent.analyzeSearchResults(siteName, currentUrl, searchResults);

  if (!aiResult.newUrl) {
    return {
      updated: false,
      url: currentUrl,
      status: 'unreachable',
      reason: aiResult.reason
    };
  }

  onLog(`🌐 [${siteName}] AI önerisi doğrulanıyor: ${aiResult.newUrl} (Model: ${aiResult.model})`);
  const newHealth = await checkSiteHealth(aiResult.newUrl);

  return {
    updated: true,
    url: newHealth.finalUrl || aiResult.newUrl,
    status: newHealth.ok ? 'active' : 'candidate',
    latencyMs: newHealth.latencyMs,
    confidence: aiResult.confidence,
    model: aiResult.model,
    reason: aiResult.reason
  };
}

module.exports = { checkSiteHealth, searchYandex, resolveLatestDomain };
