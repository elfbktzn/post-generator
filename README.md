# Daily Social Media Post Generator

Google Sheets'teki "content" sekmesinden en son günün haberlerini çeker, **Ollama** (local LLM) ile post üretir, `generated_posts.csv` dosyasına yazar.

**API key gerekmez. Tamamen local çalışır.**

## Kurulum

### 1. Ollama kur
```bash
# macOS
brew install ollama

# veya https://ollama.com adresinden indir
```

### 2. Ollama'yı başlat ve model indir
```bash
ollama serve          # arka planda çalıştır
ollama pull llama3.1  # modeli indir (~4.7GB, bir kere indirilir)
```

### 3. Python bağımlılıklarını kur
```bash
pip install -r requirements.txt
```

### 4. .env dosyasını oluştur (opsiyonel)
```bash
cp .env.example .env
```
Varsayılan ayarlar zaten çalışır. Sadece farklı model/port istersen düzenle.

## Kullanım

### Tek seferlik çalıştır
```bash
python daily_poster.py
```

### Günlük otomatik çalıştır (her gün 09:00)
```bash
python scheduler.py
```

### Özel saat belirle
```bash
python scheduler.py 14:30
```

### macOS cron ile otomatik (opsiyonel)
```bash
crontab -e
# Her gün saat 09:00'da çalıştır:
0 9 * * * cd /Users/elifbektuzunkucuksoz/Downloads/CascadeProjects/splitwise && /usr/bin/python3 daily_poster.py
```

## Nasıl Çalışır
1. Google Sheet "content" sekmesini public CSV olarak okur (auth gerekmez)
2. En son tarihteki haberleri filtreler
3. Her haber için Ollama (local LLM) ile social media postu üretir
4. Sonuçları `generated_posts.csv` dosyasına yazar (tarih, başlık, post, resim, video, zaman)

## Çıktı
Postlar `generated_posts.csv` dosyasında birikir — Google Sheet'in "post" sekmesine kopyalayabilirsin.
