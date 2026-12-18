import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createHualaRewards, InMemoryQuestionBank, InMemoryStore, RewardError, type Question,
} from '../src/rewards/index.ts';
import { samplePacks, sampleStickers } from '../src/rewards/sampleCatalog.ts';

const T0 = Date.parse('2026-12-18T03:00:00Z'); // 10:00 WIB

function q(id: string, quizId: string, answer: string | string[], extra: Partial<Question> = {}): Question {
  return { id, quizId, kind: 'single_choice', answer, difficulty: 'easy', explanation: `penjelasan ${id}`, ...extra };
}

function setup(questions: Question[], config?: Parameters<typeof createHualaRewards>[0]['config']) {
  const clock = { t: T0, now() { return this.t; } };
  const store = new InMemoryStore();
  const r = createHualaRewards({
    store, clock, random: () => 0, config,
    questions: new InMemoryQuestionBank(questions),
    stickerCatalog: { packs: samplePacks, stickers: sampleStickers },
  });
  return { r, store, clock };
}

const fiveEasy = Array.from({ length: 5 }, (_, i) => q(`q${i + 1}`, 'quiz1', 'b', { timeLimitSec: 20 }));
const answer = (attemptId: string, questionId: string, a: string, elapsedMs = 15_000) =>
  ({ userId: 'u1', attemptId, questionId, answer: a, elapsedMs });

describe('kuis: evaluasi langsung & reward', () => {
  it('jawaban benar memberi bintang + animasi; salah memberi semangat tanpa hukuman', async () => {
    const { r } = setup(fiveEasy);
    await r.quiz.startAttempt('u1', 'quiz1', 'att1');

    const ok = await r.quiz.submitAnswer(answer('att1', 'q1', 'B '));
    assert.equal(ok.correct, true);
    assert.equal(ok.starsAwarded, 1);
    assert.equal(ok.animation, 'correct_small');

    const bad = await r.quiz.submitAnswer(answer('att1', 'q2', 'a'));
    assert.equal(bad.correct, false);
    assert.equal(bad.starsAwarded, 0);
    assert.equal(bad.animation, 'wrong_encourage');
    assert.equal(bad.explanation, 'penjelasan q2');
    assert.equal(bad.balance, 1);
  });

  it('bonus cepat, streak, retry, dan perfect', async () => {
    const { r } = setup(fiveEasy);
    await r.quiz.startAttempt('u1', 'quiz1', 'att1');
    const fast = await r.quiz.submitAnswer(answer('att1', 'q1', 'b', 5_000));
    assert.equal(fast.animation, 'correct_fast');
    assert.equal(fast.starsAwarded, 2);
    await r.quiz.submitAnswer(answer('att1', 'q2', 'b'));
    const s3 = await r.quiz.submitAnswer(answer('att1', 'q3', 'b'));
    assert.equal(s3.animation, 'streak_3');
    assert.equal(s3.starsAwarded, 2);
    await r.quiz.submitAnswer(answer('att1', 'q4', 'b'));
    const s5 = await r.quiz.submitAnswer(answer('att1', 'q5', 'b'));
    assert.equal(s5.animation, 'streak_5');
    assert.equal(s5.starsAwarded, 3);

    const sum = await r.quiz.finishAttempt('u1', 'att1');
    assert.equal(sum.perfect, true);
    assert.equal(sum.perfectBonus, 5);
    assert.equal(sum.animation, 'perfect_quiz');
    assert.equal(sum.balance, 2 + 1 + 2 + 1 + 3 + 5);
    // milestone first_quiz & perfect_quiz_1 membuka stiker
    assert.deepEqual(sum.unlocked.sort(), ['a_pintar', 'a_semangat']);

    // finish lagi = idempoten
    const again = await r.quiz.finishAttempt('u1', 'att1');
    assert.equal(again.balance, sum.balance);
    assert.deepEqual(again.unlocked, []);
  });

  it('benar setelah salah dapat setengah bintang & tidak perfect', async () => {
    const { r } = setup([q('h1', 'quiz2', 'x', { difficulty: 'hard' })]);
    await r.quiz.startAttempt('u1', 'quiz2', 'a2');
    await r.quiz.submitAnswer(answer('a2', 'h1', 'y'));
    const retry = await r.quiz.submitAnswer(answer('a2', 'h1', 'x'));
    assert.equal(retry.animation, 'retry_correct');
    assert.equal(retry.starsAwarded, 1); // floor(3 * 0.5)
    const sum = await r.quiz.finishAttempt('u1', 'a2');
    assert.equal(sum.perfect, false);
  });

  it('soal yang sudah benar tidak bisa di-farm', async () => {
    const { r } = setup(fiveEasy);
    await r.quiz.startAttempt('u1', 'quiz1', 'att1');
    await r.quiz.submitAnswer(answer('att1', 'q1', 'b'));
    await assert.rejects(r.quiz.submitAnswer(answer('att1', 'q1', 'b')), RewardError);
  });

  it('mengulang kuis yang sudah perfect memberi bintang yang dikurangi', async () => {
    const { r } = setup([q('m1', 'quiz3', 'ok', { difficulty: 'hard' })]);
    await r.quiz.startAttempt('u1', 'quiz3', 'first');
    await r.quiz.submitAnswer(answer('first', 'm1', 'ok'));
    await r.quiz.finishAttempt('u1', 'first');
    await r.quiz.startAttempt('u1', 'quiz3', 'second');
    const res = await r.quiz.submitAnswer(answer('second', 'm1', 'ok'));
    assert.equal(res.starsAwarded, 0); // floor(3 * 0.25)
  });

  it('batas bintang harian & reset di hari berikutnya (WIB)', async () => {
    const qs = Array.from({ length: 4 }, (_, i) => q(`d${i}`, 'quiz4', 'b', { difficulty: 'hard' }));
    const { r, clock } = setup(qs, { limits: { dailyEarnCap: 7, adFreeRedemptionsPerDay: 2, adFreeMaxStackMin: 60 } });
    await r.quiz.startAttempt('u1', 'quiz4', 'a');
    await r.quiz.submitAnswer(answer('a', 'd0', 'b')); // 3
    await r.quiz.submitAnswer(answer('a', 'd1', 'b')); // 3
    const partial = await r.quiz.submitAnswer(answer('a', 'd2', 'b')); // 3+1 streak -> dipotong jadi 1
    assert.equal(partial.starsAwarded, 1);
    assert.equal(partial.dailyRemaining, 0);
    const capped = await r.quiz.submitAnswer(answer('a', 'd3', 'b'));
    assert.equal(capped.starsAwarded, 0);
    assert.equal(capped.animation, 'daily_cap_reached');

    clock.t = Date.parse('2026-12-18T17:30:00Z'); // 00:30 WIB tgl 19
    const ov = await r.overview('u1');
    assert.equal(ov.dailyEarnRemaining, 7);
  });

  it('pilihan ganda (multi) dinilai sebagai himpunan', async () => {
    const { r } = setup([q('mc', 'quiz5', ['a', 'c'], { kind: 'multi_choice' })]);
    await r.quiz.startAttempt('u1', 'quiz5', 'm');
    const res = await r.quiz.submitAnswer({ userId: 'u1', attemptId: 'm', questionId: 'mc', answer: ['C', 'a'], elapsedMs: 1 });
    assert.equal(res.correct, true);
  });
});

describe('tukar bintang: sesi tanpa iklan', () => {
  async function richUser(stars: number) {
    const s = setup(fiveEasy);
    await s.store.withUserLock('u1', () => s.r.wallet.applyLocked('u1', stars, 'admin_adjust', 'seed'));
    return s;
  }

  it('20 bintang = 30 menit tanpa iklan, berakhir sesuai jam server', async () => {
    const { r, clock } = await richUser(25);
    const res = await r.adFree.redeem('u1', 'adfree_30', 'req1');
    assert.equal(res.active, true);
    assert.equal(res.spent, 20);
    assert.equal(res.balance, 5);
    assert.equal(res.remainingSec, 30 * 60);
    assert.equal(await r.adFree.shouldSuppressAds('u1'), true);

    clock.t += 30 * 60_000;
    assert.equal(await r.adFree.shouldSuppressAds('u1'), false);
  });

  it('retry dengan requestId sama tidak memotong bintang dua kali', async () => {
    const { r } = await richUser(50);
    await r.adFree.redeem('u1', 'adfree_30', 'same');
    const again = await r.adFree.redeem('u1', 'adfree_30', 'same');
    assert.equal(again.balance, 30);
  });

  it('bintang kurang ditolak', async () => {
    const { r } = await richUser(10);
    await assert.rejects(r.adFree.redeem('u1', 'adfree_30', 'x'), { code: 'INSUFFICIENT_STARS' });
  });

  it('durasi bisa ditumpuk sampai batas, dan ada batas penukaran harian', async () => {
    const { r, clock } = await richUser(200);
    await r.adFree.redeem('u1', 'adfree_30', 'a');
    const stacked = await r.adFree.redeem('u1', 'adfree_30', 'b');
    assert.equal(stacked.remainingSec, 60 * 60);
    clock.t += 61 * 60_000;
    await assert.rejects(r.adFree.redeem('u1', 'adfree_30', 'c'), { code: 'DAILY_LIMIT' });
  });

  it('tidak boleh melebihi batas tumpukan', async () => {
    const { r } = await richUser(200);
    await r.adFree.redeem('u1', 'adfree_60', 'a');
    await assert.rejects(r.adFree.redeem('u1', 'adfree_30', 'b'), { code: 'LOCKED' });
    assert.equal(await r.wallet.balance('u1'), 165);
  });
});

describe('stiker WhatsApp karakter', () => {
  it('stiker default diberikan, beli dengan bintang, dan ekspor butuh >= 3 stiker', async () => {
    const { r, store } = setup(fiveEasy);
    const col = await r.stickers.collection('u1', 'pack_char_a');
    assert.deepEqual(col.filter((c) => c.owned).map((c) => c.sticker.id), ['a_hai']);
    assert.equal(col.find((c) => c.sticker.id === 'a_pintar')!.howToUnlock, 'Dapatkan nilai sempurna di 1 kuis');

    const notReady = await r.stickers.exportWhatsAppPack('u1', 'pack_char_a');
    assert.equal(notReady.ready, false);

    await store.withUserLock('u1', () => r.wallet.applyLocked('u1', 40, 'admin_adjust', 'seed'));
    await r.stickers.redeem('u1', 'a_makasih', 'r1');
    const second = await r.stickers.redeem('u1', 'a_haha', 'r2');
    assert.equal(second.balance, 10);
    await assert.rejects(r.stickers.redeem('u1', 'a_pintar', 'r3'), { code: 'INVALID' });

    const ready = await r.stickers.exportWhatsAppPack('u1', 'pack_char_a');
    assert.equal(ready.ready, true);
    assert.equal(ready.contents!.stickers.length, 3);
    assert.equal(ready.contents!.animated_sticker_pack, false);
  });

  it('beli stiker yang sama: retry aman, tidak dipotong dua kali', async () => {
    const { r, store } = setup(fiveEasy);
    await store.withUserLock('u1', () => r.wallet.applyLocked('u1', 40, 'admin_adjust', 'seed'));
    await r.stickers.redeem('u1', 'a_makasih', 'r1');
    const again = await r.stickers.redeem('u1', 'a_makasih', 'r1');
    assert.equal(again.balance, 25);
  });
});

describe('dompet', () => {
  it('permintaan bersamaan tidak membuat saldo minus', async () => {
    const { r, store } = setup(fiveEasy);
    await store.withUserLock('u1', () => r.wallet.applyLocked('u1', 20, 'admin_adjust', 'seed'));
    const results = await Promise.allSettled([
      r.adFree.redeem('u1', 'adfree_30', 'p1'),
      r.adFree.redeem('u1', 'adfree_30', 'p2'),
    ]);
    assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
    assert.equal(await r.wallet.balance('u1'), 0);
  });
});
