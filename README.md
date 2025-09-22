# Guitar Tuner

Minimal, siyah ağırlıklı web tabanlı akort uygulaması. AudioWorklet → Web Worker hattı üzerinde MPM çekirdeğiyle saniyede çoklu ölçüm alır ve ibre tabanlı dark arayüzde gösterir.

Öne çıkanlar
- Auto/Manual mod: Auto modda tel otomatik seçilir, Manual modda kullanıcı tel hattına dokunarak kilitler.
- İbre tasarımı: Merkez çizgiye göre ±50 cent aralığında akıcı kayma, düşük jitter için yumuşatılmış güncellemeler.
- Tel paneli: 6 dikey hat, uçlarında nota ve hedef frekans etiketleri (E2–E4). Aktif tel vurgu yapar.
- Akort paketleri: Standard, Drop D (D2) ve DADGAD. A4 değişimi tüm hedefleri yeniden hesaplar.
- İşitsel referans: Opsiyonel sine referansı (ses verildiğinde A4, hacim kaydırılabilir).
- PWA temeli: Manifest + offline cache; HTTPS/localhost’ta mikrofon izniyle çalışır.
- Gürültü filtresi: Adaptif RMS tabanlı noise floor + harmonicity denetimi; ince tel fundamental’larını öne çıkarmak için pre-emphasis.

Geliştirme / Çalıştırma
- Mikrofon izinleri için HTTPS veya `localhost` gereklidir.
- Hızlı başlatma:
  - `npm start` → `python3 -m http.server 5173 --bind 0.0.0.0`
  - veya: `python3 -m http.server 5173 --bind 0.0.0.0`
- Aynı ağda telefon/tablet testi:
  - Mac’in yerel IP’sini (ör. `192.168.1.42`) Sistem Ayarları → Ağ menüsünden bulun.
  - Mobil tarayıcıda `http://<yerel-ip>:5173` adresine gidin (cihazların aynı Wi‑Fi’da olması gerekir).
  - iOS’ta mikrofon izinleri HTTPS ister; LAN testleri için Safari > Ayarlar > “Yerel Ağ” izninin açık olduğundan emin olun.

Kullanım ipuçları
- "Başlat" ile mikrofonu etkinleştirip Auto modda doğrudan çalın; ibre sağa kayarsa gevşetin, sola kayarsa sıkın.
- Manuel senaryolarda Auto anahtarını kapatıp ilgili tel hattına dokunun.
- Kalibrasyon kutusundan A4 değerini 415–466 Hz aralığında güncelleyin; tel etiketlerindeki Hz değerleri eş zamanlı güncellenir.

Teknik notlar
- Worker tarafında adaptif pencere (2–8K örnek) + RMS gate ile düşük frekanslarda kararlı ölçüm.
- Paylaşımlar transferable Float32Array ile yapıldığı için SharedArrayBuffer gerektirmez.
- Gecikme: Düşük E telinde ~120–150 ms; orta tel ve üzeri ~80 ms civarı.

Service Worker notu
- Güvenli bağlamda (HTTPS) PWA modunda devrededir. `http://localhost` gibi güvensiz ortamlarda otomatik olarak devre dışı bırakılır ve varsa önceki SW kaydı silinir.
- Üretim deploy’unda HTTPS üzerinden eriştiğinizde offline cache yeniden devreye girer.
