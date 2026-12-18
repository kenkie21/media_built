// Dompet bintang: satu-satunya tempat saldo berubah. Semua mutasi tercatat
// di ledger dan idempoten (retry jaringan tidak menggandakan bintang).

import type { Clock, RewardStore } from './store.ts';
import type { LedgerEntry, LedgerReason, UserId, Wallet } from './types.ts';

export class RewardError extends Error {
  readonly code: 'INSUFFICIENT_STARS' | 'DAILY_LIMIT' | 'NOT_FOUND' | 'INVALID' | 'ALREADY_OWNED' | 'LOCKED';
  constructor(code: RewardError['code'], message: string) {
    super(message);
    this.code = code;
  }
}

/** Tanggal lokal YYYY-MM-DD di zona waktu tertentu (batas harian ikut jam pengguna). */
export function localDay(at: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

let seq = 0;
const newId = () => `led_${Date.now().toString(36)}_${(seq++).toString(36)}`;

export class StarWallet {
  private store: RewardStore;
  private clock: Clock;
  private timeZone: string;

  constructor(store: RewardStore, clock: Clock, timeZone: string) {
    this.store = store;
    this.clock = clock;
    this.timeZone = timeZone;
  }

  today(): string {
    return localDay(this.clock.now(), this.timeZone);
  }

  /**
   * Menambah/mengurangi saldo. HARUS dipanggil di dalam store.withUserLock.
   * Jika idempotencyKey sudah pernah dipakai, entri lama dikembalikan tanpa mutasi.
   */
  async applyLocked(
    userId: UserId,
    delta: number,
    reason: LedgerReason,
    idempotencyKey: string,
    meta?: Record<string, unknown>,
  ): Promise<{ entry: LedgerEntry; wallet: Wallet; duplicate: boolean }> {
    if (!Number.isInteger(delta)) throw new RewardError('INVALID', 'delta harus bilangan bulat');
    const existing = await this.store.findLedgerByKey(userId, idempotencyKey);
    if (existing) return { entry: existing, wallet: await this.store.getWallet(userId), duplicate: true };

    const w = await this.store.getWallet(userId);
    if (w.balance + delta < 0) throw new RewardError('INSUFFICIENT_STARS', `Bintang kurang: butuh ${-delta}, punya ${w.balance}`);

    w.balance += delta;
    if (delta > 0) w.lifetimeEarned += delta;
    else w.lifetimeSpent += -delta;

    const entry: LedgerEntry = {
      id: newId(), userId, delta, balanceAfter: w.balance, reason, idempotencyKey,
      localDay: this.today(), at: this.clock.now(), meta,
    };
    await this.store.appendLedger(entry);
    await this.store.saveWallet(w);
    return { entry, wallet: w, duplicate: false };
  }

  async balance(userId: UserId): Promise<number> {
    return (await this.store.getWallet(userId)).balance;
  }
}
