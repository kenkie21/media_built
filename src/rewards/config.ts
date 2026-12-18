// Konfigurasi ekonomi bintang. Semua angka di sini sebaiknya bisa diubah
// lewat remote config tanpa rilis aplikasi, agar tim bisa A/B test.

import type { AdFreeOffer, AnimationKey } from './types.ts';

export interface RewardConfig {
  /** Zona waktu default untuk batas harian (bisa dioverride per pengguna). */
  timeZone: string;

  quiz: {
    baseStars: Record<'easy' | 'medium' | 'hard', number>;
    /** Bonus jika menjawab dalam <= fastRatio * timeLimit. */
    fastBonus: number;
    fastRatio: number;
    /** Bonus sekali saat streak mencapai angka tertentu. */
    streakBonuses: Record<number, number>;
    /** Bonus jika benar pada percobaan pertama soal itu. */
    firstTryBonus: number;
    /** Bonus di akhir kuis jika semua benar. */
    perfectQuizBonus: number;
    /** Benar setelah salah tetap dapat bintang, dikali faktor ini (dibulatkan ke bawah, min 0). */
    retryMultiplier: number;
    /**
     * Mengerjakan ulang kuis yang sudah perfect: bintang dikali faktor ini.
     * Mencegah "farming" kuis yang sama berulang-ulang.
     */
    replayMultiplier: number;
  };

  limits: {
    /** Maksimal bintang yang bisa DIDAPAT per hari dari kuis. */
    dailyEarnCap: number;
    /** Maksimal jumlah penukaran tanpa iklan per hari. */
    adFreeRedemptionsPerDay: number;
    /** Maksimal akumulasi durasi tanpa iklan yang aktif sekaligus (menit). */
    adFreeMaxStackMin: number;
  };

  adFreeOffers: AdFreeOffer[];

  messages: Record<AnimationKey, string[]>;
}

export const defaultConfig: RewardConfig = {
  timeZone: 'Asia/Jakarta',

  quiz: {
    baseStars: { easy: 1, medium: 2, hard: 3 },
    fastBonus: 1,
    fastRatio: 0.5,
    streakBonuses: { 3: 1, 5: 2, 10: 5 },
    firstTryBonus: 0, // aktifkan jika soal boleh diulang dalam satu attempt
    perfectQuizBonus: 5,
    retryMultiplier: 0.5,
    replayMultiplier: 0.25,
  },

  limits: {
    dailyEarnCap: 60,
    adFreeRedemptionsPerDay: 2,
    adFreeMaxStackMin: 60,
  },

  // Usulan tim: 20 bintang = 30 menit. Paket 60 menit diberi sedikit diskon
  // supaya terasa "hemat", tetapi tetap dibatasi per hari.
  adFreeOffers: [
    { id: 'adfree_30', label: '30 menit tanpa iklan', costStars: 20, durationMin: 30 },
    { id: 'adfree_60', label: '60 menit tanpa iklan', costStars: 35, durationMin: 60 },
  ],

  messages: {
    correct_small: ['Hebat!', 'Betul sekali!', 'Mantap!'],
    correct_fast: ['Wah, cepat banget!', 'Kilat! ⚡'],
    streak_3: ['3 benar berturut-turut! 🔥'],
    streak_5: ['5 beruntun! Kamu luar biasa! 🌟'],
    perfect_quiz: ['Sempurna! Semua jawaban benar! 🏆'],
    wrong_encourage: ['Hampir! Yuk lihat penjelasannya.', 'Tidak apa-apa, coba lagi ya!'],
    retry_correct: ['Nah, sekarang benar! 👏'],
    daily_cap_reached: ['Benar! Bintang hari ini sudah penuh, lanjut besok ya ⭐'],
  },
};
