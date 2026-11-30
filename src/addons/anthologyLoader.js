const fs = require('fs');
const path = require('path');

const CONFIG_PATH = path.join(__dirname, '../../data/anthology-config.json');

class AddonManager {
  constructor() {
    this.providers = new Map();
    this.customAddons = [];
    this.loadAnthology();
  }

  loadAnthology() {
    try {
      if (fs.existsSync(CONFIG_PATH)) {
        const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
        const urls = raw.urls || {};
        for (const [key, url] of Object.entries(urls)) {
          this.providers.set(key, {
            key,
            name: this.formatName(key),
            url,
            source: 'anthology',
            status: 'unknown',
            latencyMs: null,
            lastChecked: null
          });
        }
      }
    } catch (err) {
      console.error('Anthology config yüklenemedi:', err.message);
    }
  }

  formatName(key) {
    return key
      .replace(/([A-Z])/g, ' $1')
      .replace(/[-_]/g, ' ')
      .replace(/\b\w/g, c => c.toUpperCase())
      .trim();
  }

  getAllProviders() {
    return Array.from(this.providers.values());
  }

  getProvider(key) {
    return this.providers.get(key);
  }

  updateProvider(key, patch) {
    const existing = this.providers.get(key);
    if (!existing) return null;
    const updated = { ...existing, ...patch, lastChecked: new Date().toISOString() };
    this.providers.set(key, updated);
    return updated;
  }

  addCustomAddon({ name, manifestUrl }) {
    const id = `custom_${Date.now()}`;
    const addon = { id, name: name || 'Özel Eklenti', manifestUrl, addedAt: new Date().toISOString() };
    this.customAddons.push(addon);
    return addon;
  }

  getCustomAddons() {
    return this.customAddons;
  }
}

module.exports = { AddonManager };
