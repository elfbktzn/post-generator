# Google Apps Script Kurulum Rehberi

Bilgisayarın kapalı olsa bile her gün otomatik çalışır.
Ücretsiz. Sunucu gerektirmez. Direkt Google Sheets içinde çalışır.

---

## Adım 1: Gemini API Key al (ücretsiz, 2 dakika)

1. https://aistudio.google.com/apikey adresine git
2. Google hesabınla giriş yap
3. **"Create API Key"** tıkla
4. Çıkan key'i kopyala (sk-... gibi bir string)

> Gemini API ücretsiz katmanı: **60 istek/dakika, 1500 istek/gün** — fazlasıyla yeterli.

---

## Adım 2: Google Sheets'te Apps Script aç

1. Google Sheet'ini aç (haberlerin olduğu dosya)
2. Üst menüden: **Uzantılar → Apps Script** (Extensions → Apps Script)
3. Açılan editörde `Code.gs` dosyasındaki **tüm mevcut kodu sil**
4. Bu projedeki `apps_script/Code.gs` dosyasının tüm içeriğini kopyala-yapıştır
5. **Kaydet** (Ctrl+S)

---

## Adım 3: Gemini API Key'i kaydet

1. Apps Script editöründe sol menüden **⚙️ Proje Ayarları** (Project Settings) tıkla
2. Aşağıda **"Script Properties"** bölümünü bul
3. **"Add script property"** tıkla:
   - Property: `GEMINI_API_KEY`
   - Value: Adım 1'de aldığın key
4. **Kaydet**

---

## Adım 4: İlk çalıştırma (test)

1. Apps Script editörüne geri dön
2. Üstteki fonksiyon seçiciden **`generateDailyPosts`** seç
3. **▶ Çalıştır** (Run) tıkla
4. İlk seferde **izin isteyecek** → "Gelişmiş" → "Güvenli olmayan uygulamaya git" → İzin ver
5. Google Sheet'inde **"post"** sekmesi oluşacak ve postlar yazılacak

---

## Adım 5: Günlük otomatik çalıştırmayı kur

1. Fonksiyon seçiciden **`setupDailyTrigger`** seç
2. **▶ Çalıştır** tıkla
3. Bu, her gün saat **09:00 (İstanbul saati)** script'i otomatik çalıştıracak

> Saati değiştirmek istersen `Code.gs` içinde `.atHour(9)` satırını düzenle.

---

## Nasıl Çalışır

```
Her gün 09:00'da otomatik:
  1. "content" sekmesindeki en son haberleri okur
  2. Gemini API ile her haber için post üretir
  3. "post" sekmesine yazar (tarih, başlık, post, resim, video, zaman)
  4. Daha önce üretilmiş başlıkları atlar (duplicate koruması)
```

## Önemli Notlar

- Bilgisayarın **kapalı olsa bile** çalışır (Google'ın sunucusunda koşar)
- Günde **1500 ücretsiz istek** hakkın var (yeterli)
- Post kalitesi yerel Ollama'dan **çok daha iyi** (Gemini 2.0 Flash)
- Duplicate koruması var — aynı başlık iki kez üretilmez
- Hata loglarını görmek için: Apps Script → **Execution log**
