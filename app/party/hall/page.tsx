import type { Metadata } from 'next';
import HallOfFame, { HallSignedOut } from '@/components/party/HallOfFame';
import { hallView } from '@/lib/party/hall';
import { accountNames, loadHall } from '@/lib/party/hall-store';
import { getAuthenticatedWorkoutUserId, isAdminAuthenticated } from '@/lib/security/server-auth';
import './hall.css';

export const metadata: Metadata = { title: 'Party hall of fame', robots: { index: false } };

/**
 * Anyone can open /party and join a room, so this isn't shown to just anyone: it has everyone's
 * usernames and what they did when. You need an account here to read it.
 */
export default async function HallPage() {
  const [userId, admin] = await Promise.all([getAuthenticatedWorkoutUserId(), isAdminAuthenticated()]);
  if (!userId && !admin) return <HallSignedOut />;
  const [results, names] = await Promise.all([loadHall(), accountNames()]);
  return <HallOfFame view={hallView(results, names, userId, Date.now())} />;
}
