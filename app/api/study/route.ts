import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { ApiError, handleApiError, readJsonObject, requireWorkoutUserId } from '@/lib/workout/api';
import { clampToday } from '@/lib/daily/store';
import { isDateKey } from '@/lib/habits/dates';
import { afterStudying, readPlan, readProgress, readShares, readTests, updateProgress, updateShares, updateTests } from '@/lib/study/store';
import { shareOf, unshareTest } from '@/lib/study/sharing';
import { findWorkoutUser, updateUsersData } from '@/lib/workout/users';
import {
  addQuestion, addTest, answerReview, cleanAnswer, dueMisses, editQuestion, finishAttempt, parseTestReply, removeQuestion, removeTest, renameTest,
  saveAttempt, startAttempt, StudyInputError, studyDays, studySummary, withQuestions,
} from '@/lib/study/study';
import { avoidTopics, MAX_AVOID } from '@/lib/study/prompt';
import { createSet, dropRepeats, editSet, moveTest, removeSet, setBrief, setSummaries, testsInSet } from '@/lib/study/sets';

// The signed-in account's tests and miss bank. Every request reads or writes
// only the caller's own folder; signed out there's nothing to see (401), and
// nothing is kept on the device.

const PRIVATE = { 'Cache-Control': 'no-store, private' };
const newId = () => crypto.randomBytes(9).toString('base64url');
const isId = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,64}$/.test(value);

/** `?test=` one test in full, with its attempts; `?review=1` what's due today; otherwise the overview. */
export async function GET(request: Request) {
  try {
    const userId = await requireWorkoutUserId();
    const params = new URL(request.url).searchParams;
    const today = clampToday(params.get('today'));
    const [tests, progress] = await Promise.all([readTests(userId), readProgress(userId)]);

    const testId = params.get('test');
    if (testId !== null) {
      const test = tests.tests.find((t) => t.id === testId);
      if (!test) throw new ApiError(404, 'That test isn’t here any more.');
      const share = shareOf(await readShares(userId), testId);
      return NextResponse.json({ success: true, test, attempts: progress.attempts.filter((a) => a.testId === testId), sets: tests.sets.map((s) => ({ id: s.id, title: s.title })), share }, { headers: PRIVATE });
    }
    const setId = params.get('set');
    if (setId !== null) {
      const brief = setBrief(tests, progress, setId);
      if (!brief) throw new ApiError(404, 'That set isn’t here any more.');
      const summary = studySummary(tests, progress, today);
      return NextResponse.json({ success: true, brief, tests: testsInSet(tests, setId).map((t) => summary.tests.find((row) => row.id === t.id)) }, { headers: PRIVATE });
    }
    if (params.get('review') !== null) {
      return NextResponse.json({ success: true, items: withQuestions(tests, dueMisses(progress, today)) }, { headers: PRIVATE });
    }
    const [user, plan] = await Promise.all([findWorkoutUser(userId), readPlan(userId)]);
    const days = [...new Set([...studyDays(progress), ...Object.keys(plan.eatenOn)])];
    const summary = studySummary(tests, progress, today);
    return NextResponse.json({ success: true, summary, sets: setSummaries(tests, summary.tests), studyDays: days, home: user?.studyHome === true, avoid: typeof user?.studyAvoid === 'string' ? user.studyAvoid : '' }, { headers: PRIVATE });
  } catch (error) {
    return handleApiError(error, 'Load study failed');
  }
}

/** Find a test or say it's gone. */
function testFrom<T extends { id: string }>(list: T[], id: unknown) {
  const test = isId(id) ? list.find((t) => t.id === id) : undefined;
  if (!test) throw new ApiError(404, 'That test isn’t here any more.');
  return test;
}

export async function POST(request: Request) {
  try {
    const userId = await requireWorkoutUserId();
    const body = await readJsonObject(request);
    const today = clampToday(body.today);
    const now = new Date().toISOString();

    switch (body.action) {
      case 'set-home': {
        await updateUsersData((data) => {
          const user = data.users.find((u) => u.id === userId);
          if (!user) throw new ApiError(404, 'Account not found');
          if (body.on === true) user.studyHome = true;
          else delete user.studyHome;
        });
        return NextResponse.json({ success: true }, { headers: PRIVATE });
      }
      case 'set-avoid': {
        // Topics she never wants tests to ask about (statistics, say), kept with her account.
        const avoid = avoidTopics(typeof body.avoid === 'string' ? body.avoid : '').join(', ').slice(0, MAX_AVOID);
        await updateUsersData((data) => {
          const user = data.users.find((u) => u.id === userId);
          if (!user) throw new ApiError(404, 'Account not found');
          if (avoid) user.studyAvoid = avoid;
          else delete user.studyAvoid;
        });
        return NextResponse.json({ success: true, avoid }, { headers: PRIVATE });
      }
      case 'add-test': {
        const rawPack = parseTestReply(body.text);
        const skipStems = Array.isArray(body.exclude) ? new Set(body.exclude.filter((s): s is string => typeof s === 'string')) : null;
        const pickedQuestions = skipStems?.size ? rawPack.questions.filter((q) => !skipStems.has(q.stem)) : rawPack.questions;
        if (!pickedQuestions.length) throw new StudyInputError('Pick at least one question to save.');
        const pack = { ...rawPack, questions: pickedQuestions };
        const test = await updateTests(userId, (data) => {
          // A new set is made here, so a failed save doesn't leave an empty one behind.
          const set = body.newSet ? createSet(data, body.newSet, newId, now) : data.sets.find((s) => s.id === body.setId);
          if (!set) return addTest(data, pack, body, newId, now);
          // This test's prompt settings are where the next one starts.
          if (body.settings) editSet(data, set.id, { ...body.settings, title: undefined });
          const fresh = dropRepeats(pack, testsInSet(data, set.id).flatMap((t) => t.questions.map((q) => q.stem)));
          return addTest(data, fresh, { ...body, setId: set.id }, newId, now);
        });
        return NextResponse.json({ success: true, id: test.id, count: test.questions.length }, { headers: PRIVATE });
      }
      case 'update-set': {
        await updateTests(userId, (data) => editSet(data, body.setId, body));
        return NextResponse.json({ success: true }, { headers: PRIVATE });
      }
      case 'delete-set': {
        await updateTests(userId, (data) => removeSet(data, body.setId));
        return NextResponse.json({ success: true }, { headers: PRIVATE });
      }
      case 'move-test': {
        await updateTests(userId, (data) => {
          const made = body.newSet ? createSet(data, body.newSet, newId, now) : null;
          return moveTest(data, body.testId, made ? made.id : body.setId);
        });
        return NextResponse.json({ success: true }, { headers: PRIVATE });
      }
      case 'update-test': {
        await updateTests(userId, (data) => renameTest(testFrom(data.tests, body.testId), body));
        return NextResponse.json({ success: true }, { headers: PRIVATE });
      }
      case 'delete-test': {
        await updateTests(userId, (data) => updateProgress(userId, (progress) => removeTest(data, progress, String(body.testId))));
        // Its link goes with it.
        await updateShares(userId, (data) => unshareTest(data, String(body.testId)));
        return NextResponse.json({ success: true }, { headers: PRIVATE });
      }
      case 'start': {
        const test = testFrom((await readTests(userId)).tests, body.testId);
        const attempt = await updateProgress(userId, (progress) => startAttempt(progress, test, body, newId, crypto.randomInt(2 ** 31), now));
        return NextResponse.json({ success: true, attempt }, { headers: PRIVATE });
      }
      case 'save':
      case 'finish': {
        const tests = await readTests(userId);
        const attempt = await updateProgress(userId, (progress) => {
          const found = progress.attempts.find((a) => a.id === body.attemptId);
          if (!found) throw new ApiError(404, 'That attempt isn’t here any more.');
          const test = testFrom(tests.tests, found.testId);
          // A late save from a closing tab can't change a test already handed in.
          if (!found.finishedAt) saveAttempt(found, test, body);
          if (body.action === 'finish') finishAttempt(progress, found, test, today, now);
          return found;
        });
        if (body.action === 'finish') await afterStudying(userId, today, attempt.testId);
        return NextResponse.json({ success: true, attempt }, { headers: PRIVATE });
      }
      case 'discard': {
        await updateProgress(userId, (progress) => {
          progress.attempts = progress.attempts.filter((a) => a.id !== body.attemptId || a.finishedAt);
        });
        return NextResponse.json({ success: true }, { headers: PRIVATE });
      }
      case 'review':
      case 'answer-review': {
        if (body.today !== undefined && body.today !== null && body.today !== '' && !isDateKey(body.today)) {
          throw new ApiError(400, 'Invalid date.');
        }
        if (!isId(body.questionId)) throw new ApiError(400, 'Which question?');
        const tests = await readTests(userId);
        const testWithQ = tests.tests.find((t) => t.questions.some((q) => q.id === body.questionId));
        const question = testWithQ?.questions.find((q) => q.id === body.questionId);
        const result = await updateProgress(userId, (progress) => {
          if (!question || !testWithQ) {
            for (const key of Object.keys(progress.misses)) {
              if (key === body.questionId || progress.misses[key]?.questionId === body.questionId) {
                delete progress.misses[key];
              }
            }
            return { right: false, cleared: true, box: 0, dueOn: today, counted: false, miss: undefined };
          }
          return answerReview(progress, question, cleanAnswer(question, body.answer), today, {
            testId: testWithQ.id,
            now,
            unsure: body.unsure === true,
          });
        });
        await afterStudying(userId, today);
        return NextResponse.json({
          success: true,
          right: result.right,
          cleared: result.cleared,
          box: result.box,
          dueOn: result.dueOn,
          ...(result.miss ? { miss: result.miss } : {}),
        }, { headers: PRIVATE });
      }
      case 'edit-question': {
        const question = await updateTests(userId, (data) => updateProgress(userId, (progress) => editQuestion(testFrom(data.tests, body.testId), progress, String(body.questionId), body, today)));
        return NextResponse.json({ success: true, question }, { headers: PRIVATE });
      }
      case 'add-question': {
        const question = await updateTests(userId, (data) => addQuestion(testFrom(data.tests, body.testId), body, newId));
        return NextResponse.json({ success: true, question }, { headers: PRIVATE });
      }
      case 'remove-question': {
        await updateTests(userId, (data) => updateProgress(userId, (progress) => removeQuestion(testFrom(data.tests, body.testId), progress, String(body.questionId))));
        return NextResponse.json({ success: true }, { headers: PRIVATE });
      }
      default:
        throw new ApiError(400, 'Unknown action');
    }
  } catch (error) {
    if (error instanceof StudyInputError) return handleApiError(new ApiError(error.kind === 'missing' ? 404 : 400, error.message));
    return handleApiError(error, 'Study update failed');
  }
}
