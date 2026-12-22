import { syncReaderResources } from './links';
import { readSkills, readSkillsProgress, updateSkills } from './store';

/** The account's skills and answers. Books linked to the Reader take their progress from it; only written when something moved. */
export async function readSkillsSynced(userId: string) {
  const [data, progress] = await Promise.all([readSkills(userId), readSkillsProgress(userId)]);
  if (await syncReaderResources(userId, data)) await updateSkills(userId, (fresh) => syncReaderResources(userId, fresh));
  return { data, progress };
}
