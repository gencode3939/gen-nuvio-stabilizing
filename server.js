require('dotenv').config();
const express = require('express');
const cors = require('cors');
const http = require('http');
const path = require('path');
const { WebSocketServer } = require('ws');

const { OpenRouterAgent } = require('./src/ai/openrouter');
const { resolveLatestDomain } = require('./src/browser/yandexResolver');
const { StreamStabilizer } = require('./src/stream/stabilizer');
const { AddonManager } = require('./src/addons/anthologyLoader');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server });

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Canlı log ve telemetri yayını
function broadcast(payload) {
  const msg = JSON.stringify({ ...payload, timestamp: new Date().toISOString() });
  wss.clients.forEach(client => {
    if (client.readyState === 1) {
      client.send(msg);
    }
  });
}

const aiAgent = new OpenRouterAgent(process.env.OPENROUTER_API_KEY || '');
const addonManager = new AddonManager();
const stabilizer = new StreamStabilizer(broadcast);

// ==========================================
// 1. NUVIO / STREMIO ADDON PROTOKOLÜ
// ==========================================
app.get('/manifest.json', (req, res) => {
  res.json({
    id: 'com.nuvio.ai.stabilizer',
    version: '1.0.0',
    name: 'Nuvio AI Stabilizer (TR)',
    description: 'OpenRouter AI + Yandex Otomatik Domain Çözücü & 10sn Önceden Milisaniye Senkronlu Yayın Stabilizatörü (Anthology TR)',
    resources: ['catalog', 'stream'],
    types: ['movie', 'series', 'tv'],
    catalogs: [
      { type: 'tv', id: 'nuvio_tr_live', name: 'Türkiye Canlı TV (AI Stabil)' },
      { type: 'movie', id: 'nuvio_tr_movies', name: 'Anthology Türkçe Filmler' },
      { type: 'series', id: 'nuvio_tr_series', name: 'Anthology Türkçe Diziler' }
    ],
    idPrefixes: ['tt', 'nuvio_'],
    behaviorHints: {
      configurable: true,
      configurationRequired: false
    }
  });
});

// Nuvio içinden "Ayarla / Configure" tıklandığında doğrudan paneli açar
app.get('/configure', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Nuvio oynatıcısı için doğrudan stabilize edilmiş akış proxy'si
app.get('/proxy/stream', async (req, res) => {
  const targetUrl = req.query.url;
  if (!targetUrl) return res.status(400).send('url parametresi gerekli');
  try {
    const upstream = await fetch(targetUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(10000)
    });
    res.status(upstream.status);
    const contentType = upstream.headers.get('content-type');
    if (contentType) res.setHeader('Content-Type', contentType);
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.send(buf);
  } catch (err) {
    res.status(502).send(`Proxy hatası: ${err.message}`);
  }
});

app.get('/catalog/:type/:id.json', (req, res) => {
  const { type } = req.params;
  if (type === 'tv') {
    return res.json({
      metas: [
        {
          id: 'nuvio_trt1',
          type: 'tv',
          name: 'TRT 1 HD (AI Stabilized)',
          poster: 'https://upload.wikimedia.org/wikipedia/commons/thumb/8/85/TRT_1_logo_%282021-%29.svg/512px-TRT_1_logo_%282021-%29.svg.png',
          description: '10sn ön-tarama ve milisaniye senkronlu kesintisiz yayın.'
        }
      ]
    });
  }
  res.json({ metas: [] });
});

app.get('/stream/:type/:id.json', (req, res) => {
  const { id } = req.params;
  if (id === 'nuvio_trt1') {
    return res.json({
      streams: [
        {
          name: 'AI Stabilizer (Ana + Yedek)',
          title: 'TRT 1 HD — Otomatik Geçiş Aktif',
          url: 'https://tv-trt1.medya.trt.com.tr/master.m3u8'
        }
      ]
    });
  }
  res.json({ streams: [] });
});

// ==========================================
// 2. YÖNETİM, AI VE TARAYICI API'LERİ
// ==========================================
app.get('/api/status', (req, res) => {
  res.json({
    ok: true,
    openrouterConfigured: aiAgent.hasApiKey(),
    activeModel: aiAgent.activeModel,
    providerCount: addonManager.getAllProviders().length,
    customAddonCount: addonManager.getCustomAddons().length
  });
});

app.post('/api/settings/openrouter', (req, res) => {
  const { apiKey } = req.body || {};
  aiAgent.setApiKey(apiKey);
  broadcast({
    type: 'system_log',
    message: aiAgent.hasApiKey()
      ? `🔑 OpenRouter API Key güncellendi. Sistem modeli otomatik seçti: ${aiAgent.activeModel}`
      : '⚠️ OpenRouter API Key temizlendi (Heuristik mod aktif).'
  });
  res.json({ ok: true, openrouterConfigured: aiAgent.hasApiKey(), activeModel: aiAgent.activeModel });
});

app.get('/api/providers', (req, res) => {
  res.json({
    providers: addonManager.getAllProviders(),
    customAddons: addonManager.getCustomAddons()
  });
});

app.post('/api/addons', (req, res) => {
  const { name, manifestUrl } = req.body || {};
  if (!manifestUrl) return res.status(400).json({ error: 'manifestUrl gerekli' });
  const addon = addonManager.addCustomAddon({ name, manifestUrl });
  broadcast({ type: 'system_log', message: `🧩 Yeni eklenti eklendi: ${addon.name}` });
  res.json({ ok: true, addon });
});

app.post('/api/providers/:key/resolve', async (req, res) => {
  const { key } = req.params;
  const provider = addonManager.getProvider(key);
  if (!provider) return res.status(404).json({ error: 'Sağlayıcı bulunamadı' });

  const result = await resolveLatestDomain(
    provider.key,
    provider.name,
    provider.url,
    aiAgent,
    (msg) => broadcast({ type: 'resolver_log', key: provider.key, message: msg })
  );

  const updated = addonManager.updateProvider(key, {
    url: result.url,
    status: result.status,
    latencyMs: result.latencyMs
  });

  res.json({ ok: true, provider: updated, resolution: result });
});

// ==========================================
// 3. 10SN ÖN-GEÇİŞ & MİLİSANİYE SENKRONİZASYONU
// ==========================================
app.post('/api/stabilizer/evaluate', async (req, res) => {
  try {
    const decision = await stabilizer.evaluateTelemetry(req.body || {});
    res.json(decision);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Nuvio AI Stabilizer çalışıyor: http://0.0.0.0:${PORT}`);
  console.log(`📡 Nuvio/Stremio Manifest: http://0.0.0.0:${PORT}/manifest.json`);
});
