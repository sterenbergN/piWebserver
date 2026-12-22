// What a section shows between a tap and its page arriving. Each section's loading.tsx is
// just this. It waits a moment before fading in, so a quick page never flashes it.
//
// Sections whose pages answer 404 or redirect by address (/blog, /loop-lab) don't have one:
// a page behind a loading screen has already answered 200 by the time it finds out.

export default function PageLoading() {
  return (
    <div className="page-loading" role="status">
      <span className="sr-only">Loading…</span>
      <div className="is-title" aria-hidden />
      <div aria-hidden />
      <div aria-hidden />
    </div>
  );
}
