import { beanLabel, methodInfo, type CoffeeData } from '@/lib/coffee/model';

export type CoffeeCardData = { brews: number; used: boolean; week: number; last: { icon: string; short: string; bean: string; rating: number | null; at: string } | null };

/** The last brew and how many this week. `used` is false until something's been put in the coffee log. */
export function coffeeCard(data: CoffeeData, now = Date.now()): CoffeeCardData {
  const last = data.brews[0];
  const method = last ? methodInfo(last.method, data.methods) : null;
  const bean = last?.beanId ? data.beans.find((b) => b.id === last.beanId) : undefined;
  return {
    brews: data.brews.length, used: !!(data.brews.length || data.beans.length || data.equipment.length),
    week: data.brews.filter((b) => now - new Date(b.at).getTime() < 7 * 86_400_000).length,
    last: last && method ? { icon: method.icon, short: method.short, bean: bean ? beanLabel(bean) : '', rating: last.rating || null, at: last.at } : null,
  };
}
