// Tipe data inti modul Star Point Huala.

export type UserId = string;

/** Alasan sebuah mutasi bintang terjadi. Dipakai untuk ledger & analitik. */
export type LedgerReason =
  | 'quiz_answer'        // jawaban kuis benar
  | 'quiz_bonus'         // bonus streak / perfect / first-try
  | 'daily_login'        // opsional, bonus harian
  | 'redeem_ad_free'     // tukar sesi tanpa iklan
  | 'redeem_sticker'     // tukar stiker karakter
  | 'refund'             // pembatalan oleh sistem / CS
  | 'admin_adjust';      // koreksi manual

export interface LedgerEntry {
  id: string;
  userId: UserId;
  /** positif = dapat bintang, negatif = memakai bintang */
  delta: number;
  balanceAfter: number;
  reason: LedgerReason;
  /** Kunci idempoten: mutasi dengan kunci yang sama tidak diproses dua kali. */
  idempotencyKey: string;
  /** Tanggal lokal (YYYY-MM-DD) di zona waktu pengguna, untuk batas harian. */
  localDay: string;
  at: number; // epoch ms
  meta?: Record<string, unknown>;
}

export interface Wallet {
  userId: UserId;
  balance: number;
  lifetimeEarned: number;
  lifetimeSpent: number;
}

// ---------- Kuis ----------

export type QuestionKind = 'single_choice' | 'multi_choice' | 'true_false' | 'text';

export interface Question {
  id: string;
  quizId: string;
  kind: QuestionKind;
  /** Kunci jawaban: SELALU disimpan di server, jangan dikirim ke klien. */
  answer: string | string[];
  /** Penjelasan singkat yang ditampilkan saat jawaban salah. */
  explanation?: string;
  difficulty: 'easy' | 'medium' | 'hard';
  /** Batas waktu (detik) untuk bonus cepat. Opsional. */
  timeLimitSec?: number;
}

export interface AnswerSubmission {
  userId: UserId;
  attemptId: string;      // satu sesi mengerjakan kuis
  questionId: string;
  answer: string | string[];
  /** Waktu yang dipakai menjawab, diukur oleh server (dari kirim soal s/d terima jawaban). */
  elapsedMs: number;
}

/** Kunci animasi yang dipetakan klien ke file Lottie/Rive karakter. */
export type AnimationKey =
  | 'correct_small'      // benar biasa
  | 'correct_fast'       // benar & cepat
  | 'streak_3'           // 3 benar berturut-turut
  | 'streak_5'           // 5 benar berturut-turut
  | 'perfect_quiz'       // semua benar di akhir kuis
  | 'wrong_encourage'    // salah: karakter menyemangati, TANPA hukuman
  | 'retry_correct'      // benar setelah sebelumnya salah
  | 'daily_cap_reached'; // benar tapi kuota bintang harian habis

export interface AnswerResult {
  correct: boolean;
  starsAwarded: number;
  breakdown: { base: number; fastBonus: number; streakBonus: number; firstTryBonus: number };
  animation: AnimationKey;
  /** Teks pendek untuk balon dialog karakter. */
  message: string;
  explanation?: string;
  streak: number;
  balance: number;
  /** Sisa bintang yang masih bisa didapat hari ini. */
  dailyRemaining: number;
  /** Jika jawaban ini membuka stiker / milestone baru. */
  unlocked: string[];
}

export interface QuizSummary {
  attemptId: string;
  correct: number;
  total: number;
  perfect: boolean;
  starsFromQuiz: number;
  perfectBonus: number;
  animation: AnimationKey;
  balance: number;
}

// ---------- Tanpa iklan ----------

export interface AdFreeOffer {
  id: string;
  label: string;
  costStars: number;
  durationMin: number;
}

export interface AdFreePass {
  userId: UserId;
  startsAt: number;
  endsAt: number;
  offerId: string;
}

// ---------- Stiker ----------

export interface Sticker {
  id: string;
  packId: string;
  characterId: string;
  name: string;
  /** 512x512 WebP; statis < 100 KB, animasi < 500 KB (syarat WhatsApp). */
  webpUrl: string;
  animated: boolean;
  /** Emoji wajib 1–3 per stiker (syarat WhatsApp). */
  emojis: string[];
  unlock:
    | { type: 'stars'; cost: number }
    | { type: 'milestone'; milestone: MilestoneId }
    | { type: 'default' }; // gratis dari awal
}

export interface StickerPack {
  id: string;
  characterId: string;
  name: string;
  publisher: string;
  /** Ikon tray 96x96 PNG < 50 KB (syarat WhatsApp). */
  trayIconUrl: string;
  animated: boolean;
}

export type MilestoneId =
  | 'first_quiz'
  | 'perfect_quiz_1'
  | 'perfect_quiz_5'
  | 'streak_10'
  | 'stars_lifetime_100'
  | 'stars_lifetime_500';
