# Huala — Rekomendasi Star Point sebagai Reward yang Bisa Ditukar

Dokumen ini menanggapi tiga ide tim:

1. Star point bisa ditukar, contohnya **20 bintang = 30 menit tanpa iklan**.
2. Kuis **langsung dievaluasi** per jawaban, lalu diberi bintang dan animasi yang sesuai.
3. Reward berikutnya berupa **stiker WhatsApp karakter Huala**.

Implementasinya ada di `src/rewards/`. Semua angka di bawah ini adalah default di `src/rewards/config.ts` dan sebaiknya diatur lewat remote config.

---

## 1. Prinsip utama

| Prinsip | Alasan |
|---|---|
| **Server yang menilai dan mencatat semua bintang** | Kunci jawaban tidak dikirim ke aplikasi, dan saldo hanya berubah lewat ledger. Bintang tidak bisa diakali lewat aplikasi termodifikasi atau dengan mengubah jam HP. |
| **Setiap mutasi idempoten** | Jika jaringan putus lalu aplikasi mengirim ulang, bintang tidak bertambah atau terpotong dua kali. |
| **Salah tidak dihukum** | Jawaban salah tidak mengurangi bintang. Karakter tetap menyemangati dan menampilkan penjelasan, supaya anak tidak takut mencoba. |
| **Bintang tidak bisa dibeli dengan uang dan tidak ada undian (gacha)** | Huala kemungkinan dipakai anak-anak. Reward acak berbayar berisiko melanggar kebijakan toko aplikasi dan aturan perlindungan anak. Semua hadiah dibuka secara pasti: dengan bintang atau milestone. |

## 2. Ekonomi bintang

### Cara mendapatkan bintang (default)

| Aksi | Bintang |
|---|---|
| Jawaban benar: mudah / sedang / sulit | 1 / 2 / 3 |
| Menjawab cepat (≤ 50% batas waktu) | +1 |
| Streak 3 / 5 / 10 benar beruntun | +1 / +2 / +5 (diberikan sekali saat streak tercapai) |
| Kuis sempurna (semua benar di percobaan pertama) | +5 |
| Benar setelah sebelumnya salah | 50% dari nilai normal |
| Mengulang kuis yang sudah pernah sempurna | 25% (mencegah *farming*) |
| **Batas harian** | **60 bintang/hari** (direset tengah malam WIB) |

**Simulasi:** satu kuis 10 soal mudah yang dijawab sempurna dengan kecepatan normal memberi sekitar 10 + 1 + 2 + 5 (streak) + 5 (perfect) = **23 bintang**. Artinya, **20 bintang kira-kira setara satu kuis sempurna, atau dua kuis biasa**.

### Penukaran sesi tanpa iklan

| Paket | Harga | Catatan |
|---|---|---|
| 30 menit tanpa iklan | **20 ⭐** | Sesuai usulan tim |
| 60 menit tanpa iklan | 35 ⭐ | Sedikit lebih hemat, supaya anak mau menabung |
| Batas | 2 kali tukar/hari, maksimal 60 menit aktif sekaligus | Melindungi pendapatan iklan |

**Rekomendasi:**

- **A/B test harga 20 vs 30 bintang** untuk 30 menit. Pantau retensi D7, kuis per pengguna per hari, *redemption rate*, dan pendapatan iklan per DAU. Jika retensi naik lebih tinggi daripada penurunan pendapatan iklan, harga 20 sudah tepat.
- Waktu dihitung **berdasarkan jam server (wall-clock)**: sesi tetap berjalan walaupun aplikasi ditutup. Ini paling mudah dipahami dan diterapkan. Alternatifnya, waktu hanya berkurang saat aplikasi terbuka. Opsi itu lebih adil, tetapi butuh *heartbeat* dari aplikasi; tim bisa memilihnya nanti.
- Tampilkan **hitung mundur** dan ikon "🛡️ Tanpa Iklan" di header selama sesi aktif. Kirim notifikasi 2 menit sebelum sesi berakhir.
- Ad-gate di aplikasi cukup memanggil `adFree.shouldSuppressAds(userId)`. Simpan hasilnya di cache maksimal 60 detik.

## 3. Evaluasi kuis langsung + animasi

Alur per soal:

```
Anak menjawab → POST /quiz/answer → server menilai
  → { correct, starsAwarded, animation, message, explanation, streak, balance, unlocked[] }
  → Aplikasi memutar animasi karakter + bintang terbang ke counter
```

| `animation` | Kapan diputar | Saran visual |
|---|---|---|
| `correct_small` | Benar biasa | Karakter mengangguk, 1–3 ⭐ melayang ke counter |
| `correct_fast` | Benar & cepat | Efek kilat ⚡ |
| `streak_3` / `streak_5` | Streak tercapai | Api 🔥 dan karakter menari |
| `retry_correct` | Benar setelah salah | Karakter bertepuk tangan |
| `wrong_encourage` | Salah | Karakter memberi semangat, lalu kartu penjelasan muncul. **Tanpa suara "buzz" negatif.** |
| `perfect_quiz` | Akhir kuis, semua benar | Konfeti dan trofi |
| `daily_cap_reached` | Benar, tapi kuota bintang hari ini habis | "Bintang hari ini sudah penuh, lanjut besok ya ⭐" |

Rekomendasi teknis:

- Gunakan **Lottie atau Rive**, dengan satu file per animasi per karakter. Kunci `animation` dipetakan ke file di aplikasi, sehingga desainer bisa mengganti aset tanpa mengubah API.
- Durasi animasi **≤ 1,5 detik** dan bisa di-*tap* untuk dilewati, supaya ritme kuis tidak terganggu.
- Waktu menjawab (`elapsedMs`) diukur **di server**, dari soal dikirim sampai jawaban diterima, agar bonus cepat tidak bisa dimanipulasi.

## 4. Stiker WhatsApp karakter

### Cara membuka stiker

- **Default (gratis):** 1 stiker per karakter, supaya anak langsung punya koleksi.
- **Milestone:** kuis pertama, kuis sempurna pertama, 5 kuis sempurna, streak 10, total 100 atau 500 bintang. Stiker terbuka otomatis dan muncul di `unlocked[]` bersama animasi "Stiker baru!".
- **Tukar bintang:** stiker statis sekitar 15 ⭐, stiker animasi sekitar 40 ⭐.

### Syarat teknis WhatsApp (wajib)

| Item | Ketentuan |
|---|---|
| Ukuran stiker | 512×512 px, format WebP |
| Berat file | Statis < 100 KB, animasi < 500 KB |
| Ikon tray | 96×96 px PNG, < 50 KB |
| Isi paket | 3–30 stiker. **Stiker statis dan animasi tidak boleh dicampur dalam satu paket.** |
| Emoji | 1–3 per stiker |

Konsekuensinya, tombol **"Tambahkan ke WhatsApp" baru aktif setelah anak memiliki minimal 3 stiker** dari paket tersebut. `exportWhatsAppPack()` sudah menangani aturan ini dan menghasilkan data `contents.json` dalam format sample app resmi WhatsApp.

### Integrasi di aplikasi

- **Android:** gunakan `ContentProvider` dan intent `com.whatsapp.intent.action.ENABLE_STICKER_PACK`, mengikuti repo resmi `WhatsApp/stickers`.
- **iOS:** gunakan library iOS dari repo yang sama.
- **Web/PWA:** paket stiker tidak bisa langsung ditambahkan ke WhatsApp dari web. Sebagai gantinya, bagikan satu stiker sebagai gambar lewat Web Share API.

### ⚠️ Catatan penting untuk pengguna anak

WhatsApp mensyaratkan **usia minimal 13 tahun**. Jika target Huala adalah anak di bawah 13 tahun:

- Letakkan tombol "Tambahkan ke WhatsApp" di balik **parent gate** (misalnya soal hitungan untuk orang tua) dengan pesan "Kirim stiker ke WhatsApp Ayah/Bunda".
- Ini justru menjadi kanal pemasaran: orang tua memakai stiker Huala di grup keluarga atau grup sekolah, sehingga terjadi promosi organik.
- Pastikan pengelolaan data anak sesuai UU PDP (UU 27/2022) dan Google Play Families Policy. Iklan di aplikasi anak juga harus memakai jaringan iklan bersertifikat Families.

## 5. Langkah rilis yang disarankan

| Fase | Isi | Metrik keberhasilan |
|---|---|---|
| **1** | Evaluasi kuis langsung + animasi + bintang + batas harian | Kuis selesai per pengguna ↑, tingkat menyerah di tengah kuis ↓ |
| **2** | Tukar 30/60 menit tanpa iklan (A/B test harga) | Retensi D7 ↑, pendapatan iklan per DAU tidak turun lebih dari target |
| **3** | Koleksi stiker + ekspor WhatsApp (dengan parent gate) | Jumlah paket ditambahkan, instalasi organik dari rujukan |
| **4** | Event musiman (stiker edisi Ramadan, 17-an, dll.) | Reaktivasi pengguna pasif |

## 6. Yang perlu diputuskan tim

1. Rentang usia target: menentukan perlu atau tidaknya parent gate untuk stiker.
2. Waktu sesi tanpa iklan: jam server (default) atau hanya saat aplikasi terbuka.
3. Harga final 20 vs 30 bintang (rekomendasi: A/B test).
4. Daftar karakter dan aset stiker (saat ini `sampleCatalog.ts` masih berisi data contoh).
5. Backend yang dipakai, untuk membuat implementasi `RewardStore` produksi (Postgres, Firestore, dll.).
