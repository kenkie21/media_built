// Antarmuka penyimpanan. Implementasi produksi (Postgres/Firestore/dll.)
// cukup memenuhi kontrak ini. InMemoryStore dipakai untuk tes & prototipe.

import type {
  AdFreePass, LedgerEntry, LedgerReason, MilestoneId, Question, UserId, Wallet,
} from './types.ts';

export interface QuizAttemptState {
  attemptId: string;
  userId: UserId;
  quizId: string;
  streak: number;
  bestStreak: number;
  /** questionId -> jumlah percobaan & status benar */
  answered: Record<string, { tries: number; correct: boolean }>;
  starsEarned: number;
  finished: boolean;
  /** true jika kuis ini sudah pernah perfect sebelumnya → reward dikurangi */
  isReplay: boolean;
}

export interface UserStats {
  perfectQuizzes: number;
  bestStreak: number;
  quizzesFinished: number;
}

export interface RewardStore {
  /**
   * Menjalankan fn secara eksklusif per pengguna. Di produksi: transaksi DB
   * dengan row lock (SELECT ... FOR UPDATE) pada baris wallet.
   */
  withUserLock<T>(userId: UserId, fn: () => Promise<T>): Promise<T>;

  getWallet(userId: UserId): Promise<Wallet>;
  saveWallet(w: Wallet): Promise<void>;

  appendLedger(e: LedgerEntry): Promise<void>;
  findLedgerByKey(userId: UserId, key: string): Promise<LedgerEntry | undefined>;
  sumEarned(userId: UserId, localDay: string, reasons: LedgerReason[]): Promise<number>;
  countEntries(userId: UserId, localDay: string, reason: LedgerReason): Promise<number>;
  listLedger(userId: UserId, limit: number): Promise<LedgerEntry[]>;

  getAttempt(attemptId: string): Promise<QuizAttemptState | undefined>;
  saveAttempt(a: QuizAttemptState): Promise<void>;
  hasPerfected(userId: UserId, quizId: string): Promise<boolean>;
  markPerfected(userId: UserId, quizId: string): Promise<void>;

  getStats(userId: UserId): Promise<UserStats>;
  saveStats(userId: UserId, s: UserStats): Promise<void>;

  getAdFreePass(userId: UserId): Promise<AdFreePass | undefined>;
  saveAdFreePass(p: AdFreePass): Promise<void>;

  listOwnedStickers(userId: UserId): Promise<string[]>;
  addOwnedSticker(userId: UserId, stickerId: string): Promise<void>;

  listMilestones(userId: UserId): Promise<MilestoneId[]>;
  addMilestone(userId: UserId, m: MilestoneId): Promise<void>;
}

export interface QuestionBank {
  getQuestion(questionId: string): Promise<Question | undefined>;
  listQuizQuestions(quizId: string): Promise<Question[]>;
}

export interface Clock { now(): number }
export const systemClock: Clock = { now: () => Date.now() };

// ------------------------------------------------------------------

export class InMemoryStore implements RewardStore {
  private wallets = new Map<UserId, Wallet>();
  private ledger: LedgerEntry[] = [];
  private attempts = new Map<string, QuizAttemptState>();
  private perfected = new Set<string>();
  private stats = new Map<UserId, UserStats>();
  private passes = new Map<UserId, AdFreePass>();
  private stickers = new Map<UserId, Set<string>>();
  private milestones = new Map<UserId, Set<MilestoneId>>();
  private locks = new Map<UserId, Promise<unknown>>();

  async withUserLock<T>(userId: UserId, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(userId) ?? Promise.resolve();
    const run = prev.then(fn, fn);
    this.locks.set(userId, run.catch(() => undefined));
    return run;
  }

  async getWallet(userId: UserId): Promise<Wallet> {
    return { ...(this.wallets.get(userId) ?? { userId, balance: 0, lifetimeEarned: 0, lifetimeSpent: 0 }) };
  }
  async saveWallet(w: Wallet) { this.wallets.set(w.userId, { ...w }); }

  async appendLedger(e: LedgerEntry) { this.ledger.push({ ...e }); }
  async findLedgerByKey(userId: UserId, key: string) {
    return this.ledger.find((e) => e.userId === userId && e.idempotencyKey === key);
  }
  async sumEarned(userId: UserId, localDay: string, reasons: LedgerReason[]) {
    return this.ledger
      .filter((e) => e.userId === userId && e.localDay === localDay && reasons.includes(e.reason) && e.delta > 0)
      .reduce((s, e) => s + e.delta, 0);
  }
  async countEntries(userId: UserId, localDay: string, reason: LedgerReason) {
    return this.ledger.filter((e) => e.userId === userId && e.localDay === localDay && e.reason === reason).length;
  }
  async listLedger(userId: UserId, limit: number) {
    return this.ledger.filter((e) => e.userId === userId).slice(-limit).reverse();
  }

  async getAttempt(id: string) {
    const a = this.attempts.get(id);
    return a ? structuredClone(a) : undefined;
  }
  async saveAttempt(a: QuizAttemptState) { this.attempts.set(a.attemptId, structuredClone(a)); }
  async hasPerfected(userId: UserId, quizId: string) { return this.perfected.has(`${userId}:${quizId}`); }
  async markPerfected(userId: UserId, quizId: string) { this.perfected.add(`${userId}:${quizId}`); }

  async getStats(userId: UserId) {
    return { ...(this.stats.get(userId) ?? { perfectQuizzes: 0, bestStreak: 0, quizzesFinished: 0 }) };
  }
  async saveStats(userId: UserId, s: UserStats) { this.stats.set(userId, { ...s }); }

  async getAdFreePass(userId: UserId) {
    const p = this.passes.get(userId);
    return p ? { ...p } : undefined;
  }
  async saveAdFreePass(p: AdFreePass) { this.passes.set(p.userId, { ...p }); }

  async listOwnedStickers(userId: UserId) { return [...(this.stickers.get(userId) ?? [])]; }
  async addOwnedSticker(userId: UserId, id: string) {
    if (!this.stickers.has(userId)) this.stickers.set(userId, new Set());
    this.stickers.get(userId)!.add(id);
  }

  async listMilestones(userId: UserId) { return [...(this.milestones.get(userId) ?? [])]; }
  async addMilestone(userId: UserId, m: MilestoneId) {
    if (!this.milestones.has(userId)) this.milestones.set(userId, new Set());
    this.milestones.get(userId)!.add(m);
  }
}

export class InMemoryQuestionBank implements QuestionBank {
  private byId = new Map<string, Question>();
  constructor(questions: Question[]) { for (const q of questions) this.byId.set(q.id, q); }
  async getQuestion(id: string) { return this.byId.get(id); }
  async listQuizQuestions(quizId: string) { return [...this.byId.values()].filter((q) => q.quizId === quizId); }
}
