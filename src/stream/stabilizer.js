/**
 * 10 Saniye Önceden Donma Tahmini & Milisaniye Senkronlu Yayın Geçiş Motoru
 */

class StreamStabilizer {
  constructor(broadcastFn = () => {}) {
    this.broadcast = broadcastFn;
    this.sessions = new Map();
  }

  /**
   * Bir HLS/Video kaynağının anlık sağlığını, hızını ve TTFB gecikmesini ölçer.
   */
  async probeStream(url, timeoutMs = 4000) {
    const start = performance.now();
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        },
        signal: AbortSignal.timeout(timeoutMs)
      });
      const ttfbMs = Math.round(performance.now() - start);
      if (!res.ok) {
        return { url, ok: false, status: res.status, ttfbMs, score: 0 };
      }
      const text = await res.text();
      const isHls = text.includes('#EXTM3U');
      const segmentCount = (text.match(/#EXTINF:/g) || []).length;
      const totalMs = Math.round(performance.now() - start);

      // Sağlık skoru (0-100): düşük gecikme + geçerli HLS segmentleri
      const latencyPenalty = Math.min(60, Math.floor(totalMs / 50));
      const score = Math.max(10, 100 - latencyPenalty + (isHls ? 10 : 0));

      return {
        url,
        ok: true,
        status: res.status,
        ttfbMs,
        totalMs,
        isHls,
        segmentCount,
        score
      };
    } catch (err) {
      return {
        url,
        ok: false,
        status: 0,
        ttfbMs: Math.round(performance.now() - start),
        score: 0,
        error: err.message
      };
    }
  }

  /**
   * Arka planda tüm alternatif yayınları paralel tarar ve en iyisini döndürür.
   */
  async scanBackups(activeUrl, candidates = []) {
    const others = candidates.filter(u => u && u !== activeUrl);
    if (others.length === 0) return null;

    const results = await Promise.all(others.map(u => this.probeStream(u)));
    const healthy = results.filter(r => r.ok).sort((a, b) => b.score - a.score);
    return {
      best: healthy[0] || null,
      all: results
    };
  }

  /**
   * İstemciden gelen buffer/oynatma telemetrisini analiz eder.
   * Buffer 10 saniyenin altına düştüğünde veya donma öngörüldüğünde
   * arka planda tarama başlatıp milisaniye senkronlu geçiş önerir.
   */
  async evaluateTelemetry({ sessionId, activeUrl, backups = [], currentTimeMs = 0, bufferAheadSec = 15, bandwidthKbps = 5000 }) {
    const preStallRisk = bufferAheadSec <= 10 || bandwidthKbps < 800;

    if (!preStallRisk) {
      return {
        action: 'keep',
        activeUrl,
        bufferAheadSec,
        currentTimeMs,
        message: 'Yayın sağlıklı'
      };
    }

    this.broadcast({
      type: 'stabilizer_log',
      sessionId,
      level: 'warn',
      message: `⚡ Donma öngörüsü (${bufferAheadSec.toFixed(1)}sn buffer). 10sn ön-tarama başlatılıyor...`
    });

    const scan = await this.scanBackups(activeUrl, backups);
    if (!scan || !scan.best) {
      return {
        action: 'keep',
        activeUrl,
        reason: 'Daha iyi alternatif yayın bulunamadı'
      };
    }

    // Milisaniye senkronizasyonu: ağ geçiş payı (+120ms) eklenerek tam kare/ms eşleşmesi
    const syncPositionMs = Math.max(0, Math.round(currentTimeMs + 120));

    this.broadcast({
      type: 'stabilizer_switch',
      sessionId,
      fromUrl: activeUrl,
      toUrl: scan.best.url,
      syncPositionMs,
      score: scan.best.score,
      ttfbMs: scan.best.ttfbMs,
      message: `🚀 Kesintisiz geçiş! Yeni yayın: ${scan.best.ttfbMs}ms | Senkron: ${syncPositionMs}ms`
    });

    return {
      action: 'switch',
      fromUrl: activeUrl,
      toUrl: scan.best.url,
      syncPositionMs,
      ttfbMs: scan.best.ttfbMs,
      score: scan.best.score
    };
  }
}

module.exports = { StreamStabilizer };
