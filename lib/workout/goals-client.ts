/** Delete a goal on the server. Throws with a message worth showing if it's still there. */
export async function removeGoal(id: string, send: typeof fetch = fetch): Promise<void> {
  const res = await send(`/api/workout/goals?id=${encodeURIComponent(id)}`, { method: 'DELETE' }).catch(() => null);
  if (!res) throw new Error('Could not reach the site, so the goal is still there. Try again.');
  // Already gone (deleted on another device) is what was asked for.
  if (res.ok || res.status === 404) return;
  const body = await res.json().catch(() => null);
  throw new Error(body?.message || 'Could not delete the goal. Try again.');
}
