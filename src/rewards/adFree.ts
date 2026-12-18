// Penukaran bintang -> sesi tanpa iklan.
// Waktu berakhir dihitung di server (bukan jam perangkat) supaya tidak bisa
// diakali dengan mengubah jam HP. Klien cukup memanggil status() saat
// memutuskan menampilkan iklan.

import type { RewardConfig } from './config.ts';
import type { Clock, RewardStore } from './store.ts';
import type { AdFreePass, UserId } from './types.ts';
import { RewardError, StarWallet } from './wallet.ts';

const MIN = 60_000;

export interface AdFreeStatus {
  active: boolean;
  endsAt: number | null;
  remainingSec: number;
}

export class AdFreeService {
  private store: RewardStore;
  private wallet: StarWallet;
  private cfg: RewardConfig;
  private clock: Clock;

  constructor(store: RewardStore, wallet: StarWallet, config: RewardConfig, clock: Clock) {
    this.store = store;
    this.wallet = wallet;
    this.cfg = config;
    this.clock = clock;
  }

  offers() {
    return this.cfg.adFreeOffers;
  }

  async status(userId: UserId): Promise<AdFreeStatus> {
    const p = await this.store.getAdFreePass(userId);
    const now = this.clock.now();
    if (!p || p.endsAt <= now) return { active: false, endsAt: null, remainingSec: 0 };
    return { active: true, endsAt: p.endsAt, remainingSec: Math.ceil((p.endsAt - now) / 1000) };
  }

  /** Dipakai SDK iklan/ad-gate: true berarti JANGAN tampilkan iklan. */
  async shouldSuppressAds(userId: UserId): Promise<boolean> {
    return (await this.status(userId)).active;
  }

  /**
   * Tukar bintang. Jika masih ada sesi aktif, durasi ditambahkan (stack)
   * sampai batas adFreeMaxStackMin. requestId dari klien = kunci idempoten.
   */
  async redeem(userId: UserId, offerId: string, requestId: string): Promise<AdFreeStatus & { spent: number; balance: number }> {
    const offer = this.cfg.adFreeOffers.find((o) => o.id === offerId);
    if (!offer) throw new RewardError('NOT_FOUND', `penawaran ${offerId} tidak ada`);

    return this.store.withUserLock(userId, async () => {
      const key = `adfree:${requestId}`;
      const dup = await this.store.findLedgerByKey(userId, key);
      if (dup) {
        return { ...(await this.status(userId)), spent: -dup.delta, balance: await this.wallet.balance(userId) };
      }

      const used = await this.store.countEntries(userId, this.wallet.today(), 'redeem_ad_free');
      if (used >= this.cfg.limits.adFreeRedemptionsPerDay) {
        throw new RewardError('DAILY_LIMIT', `Maksimal ${this.cfg.limits.adFreeRedemptionsPerDay} kali tukar tanpa iklan per hari`);
      }

      const now = this.clock.now();
      const current = await this.store.getAdFreePass(userId);
      const base = current && current.endsAt > now ? current.endsAt : now;
      const endsAt = base + offer.durationMin * MIN;
      if (endsAt - now > this.cfg.limits.adFreeMaxStackMin * MIN) {
        throw new RewardError('LOCKED', `Sesi tanpa iklan maksimal ${this.cfg.limits.adFreeMaxStackMin} menit sekaligus`);
      }

      const { wallet } = await this.wallet.applyLocked(userId, -offer.costStars, 'redeem_ad_free', key, {
        offerId, durationMin: offer.durationMin,
      });

      const pass: AdFreePass = {
        userId, offerId,
        startsAt: current && current.endsAt > now ? current.startsAt : now,
        endsAt,
      };
      await this.store.saveAdFreePass(pass);
      return { ...(await this.status(userId)), spent: offer.costStars, balance: wallet.balance };
    });
  }
}
