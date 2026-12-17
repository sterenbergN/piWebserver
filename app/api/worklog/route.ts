import { NextResponse } from 'next/server';
import { ApiError, handleApiError, readJsonObject, requireWorkoutUserId } from '@/lib/workout/api';
import { addLog, addTodo, carryOver, cleanRef, fixText, getDay, isDay, openDay, setDone } from '@/lib/worklog/store';

// The work log: a day of it read off its Notes pages (GET ?date=YYYY-MM-DD), and the changes the
// formatted view makes, which go onto those pages (POST). Every POST answers with the day as it
// now is. Signed out, it's a 401.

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
        const { notebook, page } = await openDay(userId, date);
        extra = { page: { notebook, page: page.id } };
        break;
      }
      case 'add-todo':
        if (!text.trim()) throw new ApiError(400, 'What’s the to-do?');
        await addTodo(userId, date, text);
        break;
      case 'add-log':
        if (!text.trim()) throw new ApiError(400, 'What did you do?');
        await addLog(userId, date, text, typeof body.clock === 'string' ? body.clock : '');
        break;
      case 'carry':
        extra = { carried: await carryOver(userId, date) };
        break;
      case 'done':
      case 'fix': {
        const ref = cleanRef(body.ref);
        if (!ref) throw new ApiError(400, 'Which item?');
        const changed = body.action === 'done' ? await setDone(userId, date, ref, body.done === true) : await fixText(userId, date, ref, text);
        if (!changed && body.action === 'fix') throw new ApiError(409, 'That line has changed on the page. Have another look.');
        break;
      }
      default:
        throw new ApiError(400, 'Unknown change');
    }
    return NextResponse.json({ success: true, ...extra, day: await getDay(userId, date) }, { headers: PRIVATE });
  } catch (error) {
    return handleApiError(error, 'Work log change failed');
  }
}
