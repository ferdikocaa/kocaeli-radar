# Kocaeli Açık Şehir Radarı

**Canlı Yayım (Ücretsiz HTTPS):** https://ferdikocaa.github.io/kocaeli-radar/

Kocaeli'nin **12 ilçesi** ve **472 resmi mahallesi** için kamu açık verilerini tek platformda birleştiren sivil şehir radarı.

## Veri Kaynakları
- **Kesin Mahalle ve İlçe Sınır Poligonları (472 Mahalle):** Türkiye Harita Verisi (`TR-D-41-001`..`TR-D-41-012`)
- **2025 TÜİK ADNKS Mahalle Nüfusları (2.160.899 Kişi):** Tüm 472 mahalle poligonuna %100 eşlenmiş güncel nüfus verisi
- **Kocaeli AFAD Resmi Toplanma Alanları (708 Alan · 8,82M m²):** T.C. Kocaeli Valiliği İl AFAD Müdürlüğü resmi envanteri ve ilçe bazlı Elektrik / Su / WC / Levha çizelgesi
- **Canlı Hava Kalitesi & 72 Saatlik Trend:** Open-Meteo / Copernicus CAMS Atmosfer API (doğrudan tarayıcıdan canlı)
- **Canlı Hava Durumu, Rüzgar & 14 Günlük Yağış:** Open-Meteo Meteoroloji API (doğrudan tarayıcıdan canlı)
- **Canlı Depremler (Son 90 Gün):** T.C. AFAD Deprem Dairesi (`deprem.afad.gov.tr/apiv2`, GitHub Actions ile 30 dakikada bir otomatik güncellenir)

## Açık JSON Dosyaları
- `data/kocaeli_districts.geojson`
- `data/kocaeli_mahalleler/<ilce_slug>.geojson`
- `data/kocaeli_afad_areas.json`
- `data/mahalle_index.json`
- `data/earthquakes_live.json`
- `data/kocaeli_sources_meta.json`
