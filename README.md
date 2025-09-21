# Guitar Tuner (Java Spring Boot + HTML/CSS)

Bu proje, gitar akort (tuner) uygulaması için temel bir iskelet sunar. Backend Java Spring Boot ile, frontend ise sade HTML/CSS (opsiyonel küçük JS) ile hazırlanmıştır. Bu yapı, hızlıca başlayıp sonrasında Mikrofon/FFT, farklı akortlar ve UI detaylarını eklemenizi kolaylaştırır.

## Özellikler
- Spring Boot REST API: Örnek akort verileri (Standart EADGBE)
- Basit frontend: Akort bilgisini listeleyen minimal sayfa
- Geliştirmeye açık: Mikrofon girişi, frekans algılama, farklı akortlar vs.

## Proje Yapısı
```
backend/
  pom.xml
  src/main/java/com/aykut/guitartuner/
    GuitarTunerApplication.java
    controller/
      TuningController.java
  src/main/resources/
    application.yml
frontend/
  index.html
  styles.css
  app.js
.gitignore
```

## Gereksinimler
- Java 17+
- Maven 3.8+

## Backend (Spring Boot)
- Çalıştırma:
  - Proje kökünde: `cd backend && mvn spring-boot:run`
- Servis varsayılan port: `http://localhost:8080`
- Örnek endpointler:
  - `GET /api/tunings` → Mevcut akortların listesi (isim + özet)
  - `GET /api/tunings/standard` → Standart akort (E2 A2 D3 G3 B3 E4) detayları

Not: İlk derlemede Maven bağımlılıklarını indirecektir (internet gerekir).

## Frontend (HTML/CSS)
- Geliştirme sırasında basit bir statik sunucu ile açabilirsiniz:
  - `cd frontend && python3 -m http.server 5500` → `http://localhost:5500`
  - veya IDE Live Server/benzeri eklentiler
- Sayfa, backend’den `http://localhost:8080/api/tunings/standard` endpoint’ini çağırır.

## Sonraki Adımlar (Öneri)
- Mikrofon/Audio API ile gerçek zamanlı frekans tespiti (Web Audio API + FFT)
- Farklı akort setleri (Drop D, DADGAD vb.)
- Hedef frekansla mevcut frekans arasındaki farkı görselleme (iğneli gösterge)
- Basit i18n (TR/EN)

## Geliştirme İpuçları
- CORS geliştirme için açık bırakıldı. Üretimde domain bazlı kısıtlama önerilir.
- Endpoint ve veri şemalarını genişletirken küçük ve bağımsız PR’lar tercih edin.

İyi çalışmalar!
