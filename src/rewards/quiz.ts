// Evaluasi kuis langsung (per jawaban) + reward bintang + kunci animasi.
// Seluruh penilaian terjadi di server; klien hanya mengirim jawaban dan
// memutar animasi sesuai `animation` yang dikembalikan.

import type { RewardConfig } from './config.ts';
import type { Clock, QuestionBank, QuizAttemptState, RewardStore } from './store.ts';
import type { AnimationKey, AnswerResult, AnswerSubmission, Question, QuizSummary, UserId } from './types.ts';
import { RewardError, StarWallet } from './wallet.ts';

const EARN_REASONS = ['quiz_answer', 'quiz_bonus'] as const;

export type ProgressHook = (userId: UserId) => Promise<string[]>;

function normalize(v: string): string {
  return v.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function isCorrect(q: Question, answer: string | string[]): boolean {
  if (q.kind === 'multi_choice') {
    const want = (Array.isArray(q.answer) ? q.answer : [q.answer]).map(normalize).sort();
    const got = [...new Set((Array.isArray(answer) ? answer : [answer]).map(normalize))].sort();
    return want.length === got.length && want.every((v, i) => v === got[i]);
  }
  if (Array.isArray(answer)) return false;
  const accepted = Array.isArray(q.answer) ? q.answer : [q.answer];
  return accepted.some((a) => normalize(a) === normalize(answer));
}

export class QuizRewardEngine {
  private store: RewardStore;
  private bank: QuestionBank;
  private wallet: StarWallet;
  private cfg: RewardConfig;
  private onProgress?: ProgressHook;
  private pickMessage: (key: AnimationKey) => string;

  constructor(opts: {
    store: RewardStore; bank: QuestionBank; wallet: StarWallet; config: RewardConfig; clock: Clock;
    onProgress?: ProgressHook; random?: () => number;
  }) {
    this.store = opts.store;
    this.bank = opts.bank;
    this.wallet = opts.wallet;
    this.cfg = opts.config;
    this.onProgress = opts.onProgress;
    const rnd = opts.random ?? Math.random;
    this.pickMessage = (key) => {
      const list = this.cfg.messages[key];
      return list[Math.floor(rnd() * list.length)] ?? '';
    };
  }

  async startAttempt(userId: UserId, quizId: string, attemptId: string): Promise<QuizAttemptState> {
    return this.store.withUserLock(userId, async () => {
      const existing = await this.store.getAttempt(attemptId);
      if (existing) {
        if (existing.userId !== userId) throw new RewardError('INVALID', 'attempt milik pengguna lain');
        return existing;
      }
      const questions = await this.bank.listQuizQuestions(quizId);
      if (questions.length === 0) throw new RewardError('NOT_FOUND', `kuis ${quizId} tidak ditemukan`);
      const a: QuizAttemptState = {
        attemptId, userId, quizId, streak: 0, bestStreak: 0, answered: {}, starsEarned: 0, finished: false,
        isReplay: await this.store.hasPerfected(userId, quizId),
      };
      await this.store.saveAttempt(a);
      return a;
    });
  }

  private async dailyRemaining(userId: UserId): Promise<number> {
    const earned = await this.store.sumEarned(userId, this.wallet.today(), [...EARN_REASONS]);
    return Math.max(0, this.cfg.limits.dailyEarnCap - earned);
  }

  async submitAnswer(sub: AnswerSubmission): Promise<AnswerResult> {
    return this.store.withUserLock(sub.userId, async () => {
      const a = await this.store.getAttempt(sub.attemptId);
      if (!a || a.userId !== sub.userId) throw new RewardError('NOT_FOUND', 'attempt tidak ditemukan');
      if (a.finished) throw new RewardError('LOCKED', 'kuis sudah selesai');
      const q = await this.bank.getQuestion(sub.questionId);
      if (!q || q.quizId !== a.quizId) throw new RewardError('NOT_FOUND', 'soal tidak ada di kuis ini');

      const prev = a.answered[q.id] ?? { tries: 0, correct: false };
      if (prev.correct) throw new RewardError('INVALID', 'soal ini sudah dijawab benar');

      const correct = isCorrect(q, sub.answer);
      const breakdown = { base: 0, fastBonus: 0, streakBonus: 0, firstTryBonus: 0 };
      let animation: AnimationKey;
      let unlocked: string[] = [];

      if (!correct) {
        a.answered[q.id] = { tries: prev.tries + 1, correct: false };
        a.streak = 0;
        await this.store.saveAttempt(a);
        return {
          correct: false, starsAwarded: 0, breakdown, animation: 'wrong_encourage',
          message: this.pickMessage('wrong_encourage'), explanation: q.explanation,
          streak: 0, balance: await this.wallet.balance(sub.userId),
          dailyRemaining: await this.dailyRemaining(sub.userId), unlocked,
        };
      }

      const qc = this.cfg.quiz;
      const isRetry = prev.tries > 0;
      a.streak += 1;
      a.bestStreak = Math.max(a.bestStreak, a.streak);

      breakdown.base = qc.baseStars[q.difficulty];
      const fast = q.timeLimitSec !== undefined && sub.elapsedMs <= q.timeLimitSec * 1000 * qc.fastRatio;
      if (fast && !isRetry) breakdown.fastBonus = qc.fastBonus;
      if (!isRetry) breakdown.firstTryBonus = qc.firstTryBonus;
      breakdown.streakBonus = qc.streakBonuses[a.streak] ?? 0;

      let raw = breakdown.base + breakdown.fastBonus + breakdown.firstTryBonus + breakdown.streakBonus;
      if (isRetry) raw = Math.floor(raw * qc.retryMultiplier);
      if (a.isReplay) raw = Math.floor(raw * qc.replayMultiplier);

      const remaining = await this.dailyRemaining(sub.userId);
      const award = Math.min(raw, remaining);

      let balance = await this.wallet.balance(sub.userId);
      if (award > 0) {
        const r = await this.wallet.applyLocked(sub.userId, award, 'quiz_answer', `quiz:${a.attemptId}:${q.id}`, {
          quizId: a.quizId, questionId: q.id, breakdown, isRetry, isReplay: a.isReplay,
        });
        balance = r.wallet.balance;
      }

      a.answered[q.id] = { tries: prev.tries + 1, correct: true };
      a.starsEarned += award;
      await this.store.saveAttempt(a);

      if (raw > 0 && award === 0) animation = 'daily_cap_reached';
      else if (breakdown.streakBonus > 0) animation = a.streak >= 5 ? 'streak_5' : 'streak_3';
      else if (isRetry) animation = 'retry_correct';
      else if (breakdown.fastBonus > 0) animation = 'correct_fast';
      else animation = 'correct_small';

      if (this.onProgress) unlocked = await this.onProgress(sub.userId);

      return {
        correct: true, starsAwarded: award, breakdown, animation, message: this.pickMessage(animation),
        streak: a.streak, balance, dailyRemaining: remaining - award, unlocked,
      };
    });
  }

  /** Menutup kuis, memberi bonus perfect, dan memperbarui statistik. Idempoten. */
  async finishAttempt(userId: UserId, attemptId: string): Promise<QuizSummary & { unlocked: string[] }> {
    return this.store.withUserLock(userId, async () => {
      const a = await this.store.getAttempt(attemptId);
      if (!a || a.userId !== userId) throw new RewardError('NOT_FOUND', 'attempt tidak ditemukan');
      const questions = await this.bank.listQuizQuestions(a.quizId);
      const correct = questions.filter((q) => a.answered[q.id]?.correct).length;
      const perfect = questions.every((q) => a.answered[q.id]?.correct && a.answered[q.id]!.tries === 1);

      let perfectBonus = 0;
      const wasFinished = a.finished;
      if (!wasFinished) {
        if (perfect) {
          let bonus = this.cfg.quiz.perfectQuizBonus;
          if (a.isReplay) bonus = Math.floor(bonus * this.cfg.quiz.replayMultiplier);
          perfectBonus = Math.min(bonus, await this.dailyRemaining(userId));
          if (perfectBonus > 0) {
            await this.wallet.applyLocked(userId, perfectBonus, 'quiz_bonus', `quiz:${attemptId}:perfect`, { quizId: a.quizId });
          }
          await this.store.markPerfected(userId, a.quizId);
        }
        a.finished = true;
        a.starsEarned += perfectBonus;
        await this.store.saveAttempt(a);

        const s = await this.store.getStats(userId);
        s.quizzesFinished += 1;
        if (perfect) s.perfectQuizzes += 1;
        s.bestStreak = Math.max(s.bestStreak, a.bestStreak);
        await this.store.saveStats(userId, s);
      } else {
        const e = await this.store.findLedgerByKey(userId, `quiz:${attemptId}:perfect`);
        perfectBonus = e?.delta ?? 0;
      }

      const unlocked = this.onProgress && !wasFinished ? await this.onProgress(userId) : [];
      return {
        attemptId, correct, total: questions.length, perfect,
        starsFromQuiz: a.starsEarned, perfectBonus,
        animation: perfect ? 'perfect_quiz' : correct > 0 ? 'correct_small' : 'wrong_encourage',
        balance: await this.wallet.balance(userId), unlocked,
      };
    });
  }
}
