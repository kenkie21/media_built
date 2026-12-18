# huala-rewards

Modul Star Point untuk Huala:

- **Dompet bintang + ledger**: idempoten, aman untuk permintaan bersamaan, dan punya batas harian.
- **Evaluasi kuis langsung**: setiap jawaban dinilai di server dan mendapat bintang, kunci animasi, serta pesan karakter.
- **Tukar bintang → sesi tanpa iklan**: default 20 ⭐ = 30 menit.
- **Koleksi stiker karakter**: dibuka lewat bintang atau milestone, lalu bisa diekspor ke paket stiker WhatsApp.

Rekomendasi produk lengkapnya ada di [`docs/REKOMENDASI.md`](docs/REKOMENDASI.md).

## Struktur

```
src/rewards/
  types.ts          tipe data (ledger, soal, hasil jawaban, stiker, …)
  config.ts         angka ekonomi bintang (bisa diatur lewat remote config)
  store.ts          antarmuka RewardStore/QuestionBank + implementasi in-memory
  wallet.ts         StarWallet: satu-satunya tempat saldo berubah
  quiz.ts           QuizRewardEngine: nilai jawaban → bintang + animasi
  adFree.ts         AdFreeService: tukar bintang → sesi tanpa iklan
  stickers.ts       StickerService: koleksi, milestone, ekspor WhatsApp
  sampleCatalog.ts  contoh katalog stiker (ganti dengan aset asli)
  index.ts          createHualaRewards(): merangkai semua modul
```

## Pemakaian

```ts
import { createHualaRewards, InMemoryStore, InMemoryQuestionBank } from './src/rewards/index.ts';
import { samplePacks, sampleStickers } from './src/rewards/sampleCatalog.ts';

const rewards = createHualaRewards({
  store: new InMemoryStore(),                 // ganti dengan implementasi DB
  questions: new InMemoryQuestionBank(soal),
  stickerCatalog: { packs: samplePacks, stickers: sampleStickers },
});

// Kuis
await rewards.quiz.startAttempt(userId, 'quiz-hewan-1', attemptId);
const r = await rewards.quiz.submitAnswer({ userId, attemptId, questionId, answer: 'b', elapsedMs });
// → r.animation = 'streak_3', r.starsAwarded = 2, r.message = '3 benar berturut-turut! 🔥', r.unlocked = [...]
const summary = await rewards.quiz.finishAttempt(userId, attemptId);

// Tanpa iklan
await rewards.adFree.redeem(userId, 'adfree_30', requestId);   // potong 20 ⭐
if (await rewards.adFree.shouldSuppressAds(userId)) { /* jangan tampilkan iklan */ }

// Stiker
await rewards.stickers.collection(userId, 'pack_char_a');
await rewards.stickers.redeem(userId, 'a_makasih', requestId);
const wa = await rewards.stickers.exportWhatsAppPack(userId, 'pack_char_a');
// wa.ready → kirim wa.contents ke modul native Android/iOS untuk ditambahkan ke WhatsApp
```

### Usulan endpoint API

| Method | Path | Fungsi |
|---|---|---|
| GET | `/rewards/overview` | `overview()`: saldo, status tanpa iklan, sisa kuota harian, daftar paket |
| POST | `/quiz/:quizId/attempts` | `quiz.startAttempt` |
| POST | `/quiz/attempts/:id/answers` | `quiz.submitAnswer` |
| POST | `/quiz/attempts/:id/finish` | `quiz.finishAttempt` |
| POST | `/rewards/ad-free/redeem` | `adFree.redeem` (header `Idempotency-Key`) |
| GET | `/rewards/ad-free/status` | `adFree.status` |
| GET | `/stickers?pack=` | `stickers.collection` |
| POST | `/stickers/:id/redeem` | `stickers.redeem` |
| GET | `/stickers/packs/:id/whatsapp` | `stickers.exportWhatsAppPack` |

## Menjalankan

Butuh Node ≥ 22.18 (TypeScript dijalankan langsung lewat type stripping).

```
npm install
npm test          # 15 tes: kuis, batas harian, tanpa iklan, stiker, konkurensi
npm run typecheck
```

## Untuk produksi

Buat implementasi `RewardStore` di atas database. `withUserLock` harus berupa transaksi dengan row lock pada baris wallet, dan `idempotencyKey` di ledger diberi unique index `(user_id, idempotency_key)`.
