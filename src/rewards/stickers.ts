// Koleksi stiker karakter Huala: dibuka lewat bintang atau milestone, lalu
// bisa diekspor sebagai paket stiker WhatsApp.

import type { RewardStore } from './store.ts';
import type { MilestoneId, Sticker, StickerPack, UserId } from './types.ts';
import { RewardError, StarWallet } from './wallet.ts';

/** Batas resmi WhatsApp untuk satu paket stiker. */
export const WHATSAPP_LIMITS = {
  minStickersPerPack: 3,
  maxStickersPerPack: 30,
  stickerSizePx: 512,
  staticMaxKB: 100,
  animatedMaxKB: 500,
  trayIconSizePx: 96,
  trayIconMaxKB: 50,
  maxEmojisPerSticker: 3,
} as const;

export const MILESTONE_RULES: Record<MilestoneId, (s: {
  quizzesFinished: number; perfectQuizzes: number; bestStreak: number; lifetimeEarned: number;
}) => boolean> = {
  first_quiz: (s) => s.quizzesFinished >= 1,
  perfect_quiz_1: (s) => s.perfectQuizzes >= 1,
  perfect_quiz_5: (s) => s.perfectQuizzes >= 5,
  streak_10: (s) => s.bestStreak >= 10,
  stars_lifetime_100: (s) => s.lifetimeEarned >= 100,
  stars_lifetime_500: (s) => s.lifetimeEarned >= 500,
};

export interface StickerCollectionItem {
  sticker: Sticker;
  owned: boolean;
  /** Teks untuk kartu stiker yang masih terkunci. */
  howToUnlock: string;
}

export interface WhatsAppPackExport {
  ready: boolean;
  reason?: string;
  /** Format contents.json seperti di sample app resmi WhatsApp stickers. */
  contents?: {
    identifier: string;
    name: string;
    publisher: string;
    tray_image_file: string;
    image_data_version: string;
    avoid_cache: boolean;
    animated_sticker_pack: boolean;
    stickers: { image_file: string; emojis: string[] }[];
  };
}

const MILESTONE_LABEL: Record<MilestoneId, string> = {
  first_quiz: 'Selesaikan kuis pertamamu',
  perfect_quiz_1: 'Dapatkan nilai sempurna di 1 kuis',
  perfect_quiz_5: 'Dapatkan nilai sempurna di 5 kuis',
  streak_10: 'Jawab benar 10 kali berturut-turut',
  stars_lifetime_100: 'Kumpulkan total 100 bintang',
  stars_lifetime_500: 'Kumpulkan total 500 bintang',
};

export class StickerService {
  private store: RewardStore;
  private wallet: StarWallet;
  private packs: Map<string, StickerPack>;
  private stickers: Map<string, Sticker>;

  constructor(store: RewardStore, wallet: StarWallet, catalog: { packs: StickerPack[]; stickers: Sticker[] }) {
    this.store = store;
    this.wallet = wallet;
    this.packs = new Map(catalog.packs.map((p) => [p.id, p]));
    this.stickers = new Map(catalog.stickers.map((s) => [s.id, s]));
    for (const s of catalog.stickers) {
      if (!this.packs.has(s.packId)) throw new Error(`stiker ${s.id} merujuk paket ${s.packId} yang tidak ada`);
      if (s.emojis.length < 1 || s.emojis.length > WHATSAPP_LIMITS.maxEmojisPerSticker) {
        throw new Error(`stiker ${s.id}: WhatsApp butuh 1–3 emoji`);
      }
      if (s.animated !== this.packs.get(s.packId)!.animated) {
        throw new Error(`stiker ${s.id}: WhatsApp tidak mengizinkan stiker animasi & statis dalam satu paket`);
      }
    }
  }

  /**
   * Cek milestone baru dan buka stiker yang terkait. Dipanggil DI DALAM
   * withUserLock (mis. sebagai onProgress dari QuizRewardEngine).
   * Mengembalikan id stiker yang baru terbuka.
   */
  async checkMilestonesLocked(userId: UserId): Promise<string[]> {
    const [stats, wallet, have] = await Promise.all([
      this.store.getStats(userId), this.store.getWallet(userId), this.store.listMilestones(userId),
    ]);
    const facts = { ...stats, lifetimeEarned: wallet.lifetimeEarned };
    const owned = new Set(await this.store.listOwnedStickers(userId));
    const unlocked: string[] = [];
    for (const m of Object.keys(MILESTONE_RULES) as MilestoneId[]) {
      if (have.includes(m) || !MILESTONE_RULES[m](facts)) continue;
      await this.store.addMilestone(userId, m);
      for (const s of this.stickers.values()) {
        if (s.unlock.type === 'milestone' && s.unlock.milestone === m && !owned.has(s.id)) {
          await this.store.addOwnedSticker(userId, s.id);
          unlocked.push(s.id);
        }
      }
    }
    return unlocked;
  }

  /** Stiker default (gratis) diberikan saat pengguna pertama kali membuka koleksi. */
  private async grantDefaultsLocked(userId: UserId) {
    const owned = new Set(await this.store.listOwnedStickers(userId));
    for (const s of this.stickers.values()) {
      if (s.unlock.type === 'default' && !owned.has(s.id)) await this.store.addOwnedSticker(userId, s.id);
    }
  }

  async collection(userId: UserId, packId?: string): Promise<StickerCollectionItem[]> {
    return this.store.withUserLock(userId, async () => {
      await this.grantDefaultsLocked(userId);
      const owned = new Set(await this.store.listOwnedStickers(userId));
      return [...this.stickers.values()]
        .filter((s) => !packId || s.packId === packId)
        .map((s) => ({
          sticker: s,
          owned: owned.has(s.id),
          howToUnlock:
            s.unlock.type === 'stars' ? `Tukar ${s.unlock.cost} bintang`
            : s.unlock.type === 'milestone' ? MILESTONE_LABEL[s.unlock.milestone]
            : 'Gratis',
        }));
    });
  }

  async redeem(userId: UserId, stickerId: string, requestId: string): Promise<{ stickerId: string; balance: number }> {
    const s = this.stickers.get(stickerId);
    if (!s) throw new RewardError('NOT_FOUND', 'stiker tidak ditemukan');
    if (s.unlock.type !== 'stars') throw new RewardError('INVALID', 'stiker ini tidak bisa dibeli dengan bintang');
    const cost = s.unlock.cost;

    return this.store.withUserLock(userId, async () => {
      const key = `sticker:${stickerId}`; // satu stiker hanya bisa dibeli sekali
      const owned = await this.store.listOwnedStickers(userId);
      if (owned.includes(stickerId)) {
        if (await this.store.findLedgerByKey(userId, key)) {
          return { stickerId, balance: await this.wallet.balance(userId) }; // retry -> idempoten
        }
        throw new RewardError('ALREADY_OWNED', 'stiker sudah dimiliki');
      }
      const { wallet } = await this.wallet.applyLocked(userId, -cost, 'redeem_sticker', key, { stickerId, requestId });
      await this.store.addOwnedSticker(userId, stickerId);
      return { stickerId, balance: wallet.balance };
    });
  }

  /**
   * Data untuk tombol "Tambahkan ke WhatsApp". Hanya stiker yang dimiliki
   * yang ikut, dan paket harus berisi minimal 3 stiker.
   * Aplikasi Android/iOS yang mengirim paket ini ke WhatsApp.
   */
  async exportWhatsAppPack(userId: UserId, packId: string): Promise<WhatsAppPackExport> {
    const pack = this.packs.get(packId);
    if (!pack) throw new RewardError('NOT_FOUND', 'paket tidak ditemukan');
    const owned = new Set(await this.store.listOwnedStickers(userId));
    const mine = [...this.stickers.values()].filter((s) => s.packId === packId && owned.has(s.id));
    if (mine.length < WHATSAPP_LIMITS.minStickersPerPack) {
      return {
        ready: false,
        reason: `Kumpulkan minimal ${WHATSAPP_LIMITS.minStickersPerPack} stiker ${pack.name} dulu (sekarang ${mine.length}).`,
      };
    }
    const chosen = mine.slice(0, WHATSAPP_LIMITS.maxStickersPerPack);
    return {
      ready: true,
      contents: {
        // identifier per pengguna + versi, agar WhatsApp memperbarui paket saat koleksi bertambah
        identifier: `${pack.id}.${userId}`,
        name: pack.name,
        publisher: pack.publisher,
        tray_image_file: pack.trayIconUrl,
        image_data_version: String(chosen.length),
        avoid_cache: false,
        animated_sticker_pack: pack.animated,
        stickers: chosen.map((s) => ({ image_file: s.webpUrl, emojis: s.emojis })),
      },
    };
  }
}
