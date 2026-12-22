import RecapPage from '@/components/recap/RecapPage';

export default async function Page({ searchParams }: { searchParams: Promise<{ of?: string | string[] }> }) {
  return <RecapPage first={(await searchParams).of === 'year' ? 'year' : 'week'} />;
}
