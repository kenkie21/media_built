// Titik masuk modul Star Point Huala.
// Contoh pemakaian ada di README.md.

import { AdFreeService } from './adFree.ts';
import { defaultConfig, type RewardConfig } from './config.ts';
import { QuizRewardEngine } from './quiz.ts';
import { StickerService } from './stickers.ts';
import { systemClock, type Clock, type QuestionBank, type RewardStore } from './store.ts';
import type { Sticker, StickerPack, UserId } from './types.ts';
import { StarWallet } from './wallet.ts';

export * from './types.ts';
export * from './config.ts';
export * from './store.ts';
export { StarWallet, RewardError, localDay } from './wallet.ts';
export { QuizRewardEngine, isCorrect } from './quiz.ts';
export { AdFreeService } from './adFree.ts';
export { StickerService, WHATSAPP_LIMITS, MILESTONE_RULES } from './stickers.ts';

export interface HualaRewardsOptions {
  store: RewardStore;
  questions: QuestionBank;
  stickerCatalog: { packs: StickerPack[]; stickers: Sticker[] };
  config?: Partial<RewardConfig>;
  clock?: Clock;
  random?: () => number;
}

export function createHualaRewards(opts: HualaRewardsOptions) {
  const config: RewardConfig = { ...defaultConfig, ...opts.config };
  const clock = opts.clock ?? systemClock;
  const wallet = new StarWallet(opts.store, clock, config.timeZone);
  const stickers = new StickerService(opts.store, wallet, opts.stickerCatalog);
  const quiz = new QuizRewardEngine({
    store: opts.store, bank: opts.questions, wallet, config, clock, random: opts.random,
    onProgress: (userId) => stickers.checkMilestonesLocked(userId),
  });
  const adFree = new AdFreeService(opts.store, wallet, config, clock);

  return {
    config, wallet, quiz, adFree, stickers,

    /** Ringkasan untuk header/profil: saldo, status tanpa iklan, sisa kuota hari ini. */
    async overview(userId: UserId) {
      const [w, ad, earnedToday] = await Promise.all([
        opts.store.getWallet(userId),
        adFree.status(userId),
        opts.store.sumEarned(userId, wallet.today(), ['quiz_answer', 'quiz_bonus']),
      ]);
      return {
        balance: w.balance,
        lifetimeEarned: w.lifetimeEarned,
        adFree: ad,
        dailyEarnRemaining: Math.max(0, config.limits.dailyEarnCap - earnedToday),
        adFreeOffers: config.adFreeOffers.map((o) => ({ ...o, affordable: w.balance >= o.costStars })),
      };
    },
  };
}

export type HualaRewards = ReturnType<typeof createHualaRewards>;
