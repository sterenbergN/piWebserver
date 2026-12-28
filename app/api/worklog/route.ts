import { NextResponse } from 'next/server';
import { ApiError, handleApiError, readJsonObject, requireWorkoutUserId } from '@/lib/workout/api';
import { daysBetween, localToday } from '@/lib/habits/dates';
import { isAnchor, MAX_REPEATS, removeRepeat } from '@/lib/worklog/kept';
import { isEvery } from '@/lib/worklog/repeats';
import {
  addLog, addMorePage, addTodo, carryOver, cleanRef, cleanRemoved, editRepeat, fixText, getDay, isDay, isTimes, moveTodo, noteDropped, noteTodo, openDay, putDue, putRepeat,
  removeItem, repeatsAt, restoreItem, saveRepeat, setDone, setPriority, setTimes, tieEntry,
} from '@/lib/worklog/store';

// The work log: a day of it read off its Notes pages (GET ?date=YYYY-MM-DD), and the changes the
// formatted view makes, which go onto those pages (POST). Every POST answers with the day as it
// now is, or with the day in `view` when what changed was on another (yesterday's unfinished).
// GET with &repeats=1 answers the to-dos that come round again instead. Signed out, it's a 401.

const PRIVATE = { 'Cache-Control': 'no-store, private' };

export async function GET(request: Request) {
  try {
    const userId = await requireWorkoutUserId();
    const query = new URL(request.url).searchParams;
    const date = query.get('date');
    if (!isDay(date)) throw new ApiError(400, 'Which day?');
    if (query.has('repeats')) return NextResponse.json({ success: true, repeats: await repeatsAt(userId, date) }, { headers: PRIVATE });
    return NextResponse.json({ success: true, day: await getDay(userId, date) }, { headers: PRIVATE });
  } catch (error) {
    return handleApiError(error, 'Work log failed to load');
  }
}

export async function POST(request: Request) {
  try {
    const userId = await requireWorkoutUserId();
    const body = await readJsonObject(request);
    if (!isDay(body.date)) throw new ApiError(400, 'Which day?');
    const date = body.date;
    const text = typeof body.text === 'string' ? body.text : '';
    let extra: Record<string, unknown> = {};
    switch (body.action) {
      case 'open': {
        // The day's last page: where the writing carries on.
        const { notebook, pages } = await openDay(userId, date);
        extra = { page: { notebook, page: pages[pages.length - 1].id } };
        break;
      }
      case 'more-page': {
        const { notebook, page } = await addMorePage(userId, date);
        extra = { page: { notebook, page: page.id } };
        break;
      }
      case 'add-todo':
        if (!text.trim()) throw new ApiError(400, 'What’s the to-do?');
        await addTodo(userId, date, text);
        break;
      case 'add-log':
        if (!text.trim()) throw new ApiError(400, 'What did you do?');
        await addLog(userId, date, text, typeof body.clock === 'string' ? body.clock : '', isAnchor(body.todo) ? body.todo : null, typeof body.rest === 'boolean' ? body.rest : undefined);
        break;
      case 'carry':
        extra = { carried: await carryOver(userId, date) };
        break;
      case 'tie':
        if (!isAnchor(body.entry) || (body.todo !== null && !isAnchor(body.todo))) throw new ApiError(400, 'Which entry and to-do?');
        if (!await tieEntry(userId, date, body.entry, body.todo)) throw new ApiError(409, 'That entry or to-do has changed on the page. Have another look.');
        break;
      case 'remove': {
        const ref = cleanRef(body.ref);
        if (!ref) throw new ApiError(400, 'Which item?');
        const removed = await removeItem(userId, date, ref);
        if (!removed) throw new ApiError(409, 'That line has changed on the page. Have another look.');
        extra = { removed };
        break;
      }
      case 'restore': {
        const removed = cleanRemoved(body.removed);
        if (!removed) throw new ApiError(400, 'Nothing to put back.');
        if (!await restoreItem(userId, date, removed)) throw new ApiError(409, 'Its page has gone, so it can’t be put back.');
        // It's back, so why it went doesn't matter any more.
        if (isAnchor(body.anchor)) await noteDropped(userId, date, { anchor: body.anchor, kind: 'todo', text: '', note: '' });
        break;
      }
      case 'note':
        if (!isAnchor(body.anchor)) throw new ApiError(400, 'Which to-do?');
        if (!await noteTodo(userId, date, body.anchor, text)) throw new ApiError(409, 'That to-do has changed on the page. Have another look.');
        break;
      case 'drop-note':
        // Why something was taken off. `text` is what it said, since it isn't on the page any more.
        if (!isAnchor(body.anchor)) throw new ApiError(400, 'Which item?');
        await noteDropped(userId, date, { anchor: body.anchor, kind: body.kind === 'log' ? 'log' : 'todo', text, note: typeof body.note === 'string' ? body.note : '' });
        break;
      case 'due':
        // Only onto today's page, wherever today is: a clock set wrong mustn't use up next month's.
        extra = { put: Math.abs(daysBetween(localToday(), date)) <= 1 ? await putDue(userId, date) : 0 };
        break;
      case 'repeat-add':
        if (!text.trim() || !isEvery(body.every)) throw new ApiError(400, 'What’s the to-do, and how often?');
        if (!await saveRepeat(userId, text, body.every, isDay(body.last) ? body.last : undefined)) throw new ApiError(400, `That’s ${MAX_REPEATS} already. Take one off first.`);
        break;
      case 'repeat-change':
      case 'repeat-remove':
      case 'repeat-put': {
        if (typeof body.id !== 'string') throw new ApiError(400, 'Which one?');
        const found = body.action === 'repeat-put' ? await putRepeat(userId, body.id, date)
          : body.action === 'repeat-remove' ? await removeRepeat(userId, body.id)
            : await editRepeat(userId, body.id, { text: text.trim() ? text : undefined, every: isEvery(body.every) ? body.every : undefined });
        if (!found) throw new ApiError(409, 'That one isn’t on the list any more.');
        break;
      }
      case 'done':
      case 'times':
      case 'priority':
      case 'fix':
      case 'move': {
        const ref = cleanRef(body.ref);
        if (!ref) throw new ApiError(400, 'Which item?');
        const times = typeof body.clock === 'string' ? body.clock : '';
        if (body.action === 'times' && !isTimes(times)) throw new ApiError(400, 'When did it start or finish?');
        if (body.action === 'move' && !isDay(body.to)) throw new ApiError(400, 'Which day should it go to?');
        const changed = body.action === 'done' ? await setDone(userId, date, ref, body.done === true)
          : body.action === 'priority' ? await setPriority(userId, date, ref, body.priority === 2 ? 2 : body.priority === 1 ? 1 : 0)
          : body.action === 'times' ? await setTimes(userId, date, ref, times, typeof body.rest === 'boolean' ? body.rest : undefined)
          : body.action === 'move' ? await moveTodo(userId, date, ref, body.to as string)
            : await fixText(userId, date, ref, text);
        if (!changed && body.action !== 'done') throw new ApiError(409, 'That line has changed on the page. Have another look.');
        break;
      }
      default:
        throw new ApiError(400, 'Unknown change');
    }
    return NextResponse.json({ success: true, ...extra, day: await getDay(userId, isDay(body.view) ? body.view : date) }, { headers: PRIVATE });
  } catch (error) {
    return handleApiError(error, 'Work log change failed');
  }
}
