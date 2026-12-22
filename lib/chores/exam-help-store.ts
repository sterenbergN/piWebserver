import fs from 'fs/promises';
import { readJson, updateJson } from '@/lib/json-store';
import { emptyChoresData, normalizeChoresData, type ChoresData } from './chores';
import { endHelp, type ExamHelp } from './exam-help';
import { choresFile, describeHousehold, examHelpFile, findHousehold, type Household } from './households';

// Reading exam-week help, for its route and Today's summary. It ends by itself once the
// exam has passed, the next time someone in the household looks.

export const readHelp = (household: Household) => readJson<ExamHelp | null>(examHelpFile(household.id), null);

export function changeHelpChores(household: Household, today: string, mutate: (data: ChoresData) => void) {
  return updateJson<ChoresData, void>(choresFile(household.id), emptyChoresData(), (stored) => {
    const next = normalizeChoresData(stored, today);
    mutate(next);
    Object.assign(stored, next);
  });
}

export async function finishHelp(household: Household, help: ExamHelp, today: string) {
  await changeHelpChores(household, today, (data) => endHelp(data, help));
  await fs.rm(examHelpFile(household.id), { force: true });
}

/** The help on now, as this member sees it, and whether there's anyone to ask. */
export async function helpAnswer(userId: string, today: string) {
  const household = await findHousehold(userId);
  if (!household) return { help: null, canAsk: false };
  let help = await readHelp(household);
  if (help && help.until < today) {
    await finishHelp(household, help, today);
    help = null;
  }
  const { members } = await describeHousehold(household, userId);
  const nameOf = (id: string | null) => members.find((m) => m.id === id)?.name ?? 'Someone';
  return {
    canAsk: members.length > 1,
    help: help && {
      title: help.title,
      until: help.until,
      name: nameOf(help.by),
      mine: help.by === userId,
      moved: help.moved.length,
      movedTo: help.moved[0]?.to ? nameOf(help.moved[0].to) : null,
      movedToMe: help.moved[0]?.to === userId,
    },
  };
}
