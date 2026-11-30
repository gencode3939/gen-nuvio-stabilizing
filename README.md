# Nuvio AI Stabilizer (TR)

Nuvio ve Stremio için **OpenRouter AI** destekli otomatik domain çözücü (Yandex arka plan tarayıcısı) ve **10 saniye önceden milisaniye senkronlu** kesintisiz yayın stabilizatörü.

## Özellikler
- **Nuvio & Stremio Tek URL Eklenti Desteği:** `/manifest.json` üzerinden doğrudan kurulur.
- **Anthology Türkiye Havuzu:** `falsisdev/anthology` sağlayıcılarını otomatik içe aktarır + özel eklenti eklenebilir.
- **OpenRouter AI Agent:** Modeli sistem otomatik seçer (`google/gemini-2.0-flash-001` → `openai/gpt-4o-mini` → `meta-llama/llama-3.3-70b-instruct:free`).
- **Arka Plan Yandex Tarayıcısı:** Site erişilemediğinde Yandex'te güncel giriş adresini arar, AI ile doğrular ve otomatik bağlanır.
- **10sn Ön-Geçiş & Milisaniye Senkronizasyonu:** Buffer 10 saniyenin altına düştüğünde yedek yayınları paralel tarar ve milisaniye eşleşmesiyle kesintisiz geçiş yapar.

## Kurulum ve Çalıştırma
```bash
npm install
cp .env.example .env
# İsteğe bağlı: .env içine OPENROUTER_API_KEY ekleyin (panelden de girilebilir)
npm start
```

## Nuvio / Stremio Eklenti Linki (Telefondan & Her Yerden Erişim)
Nuvio veya Stremio eklenti kurulum ekranına doğrudan aşağıdaki GitHub Raw linkini yapıştırabilirsiniz:

```text
https://raw.githubusercontent.com/gencode3939/gen-nuvio-stabilizing/arena/622cc235-gen-nuvio-stabilizing/manifest.json
```

### Vercel ile 7/24 Bulut Sunucusu (Önerilen — Telefondan Tam AI & Stabilizatör Erişimi)
Bu repo `vercel.json` içerir. Vercel'e deploy ettiğinizde `https://<sizin-projeniz>.vercel.app/manifest.json` adresi üzerinden AI + Yandex + 10sn ön-geçiş özellikleriyle telefondan da kesintisiz çalışır.

## Kontrol Paneli
Tarayıcıdan açın:
```text
http://localhost:3000
```
