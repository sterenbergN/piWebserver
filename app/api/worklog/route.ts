import { NextResponse } from 'next/server';
import { ApiError, handleApiError, readJsonObject, requireWorkoutUserId } from '@/lib/workout/api';
import { addLog, addMorePage, addTodo, carryOver, cleanRef, cleanRemoved, fixText, getDay, isDay, moveTodo, openDay, removeItem, restoreItem, setDone, tieEntry } from '@/lib/worklog/store';
import { isAnchor } from '@/lib/worklog/ties';

// The work log: a day of it read off its Notes pages (GET ?date=YYYY-MM-DD), and the changes the
// formatted view makes, which go onto those pages (POST). Every POST answers with the day as it
// now is, or with the day in `view` when what changed was on another (yesterday's unfinished). Signed out, it's a 401.

const PRIVATE = { 'Cache-Control': 'no-store, private' };

export async function GET(request: Request) {
  try {
    const userId = await requireWorkoutUserId();
    const date = new URL(request.url).searchParams.get('date');
    if (!isDay(date)) throw new ApiError(400, 'Which day?');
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
        await addLog(userId, date, text, typeof body.clock === 'string' ? body.clock : '', isAnchor(body.todo) ? body.todo : null);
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
        break;
      }
      case 'done':
      case 'fix':
      case 'move': {
        const ref = cleanRef(body.ref);
        if (!ref) throw new ApiError(400, 'Which item?');
        if (body.action === 'move' && !isDay(body.to)) throw new ApiError(400, 'Which day should it go to?');
        const changed = body.action === 'done' ? await setDone(userId, date, ref, body.done === true)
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
