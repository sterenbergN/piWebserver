// Node.js-only startup work, loaded by instrumentation.ts (never bundled for the Edge runtime).
export async function registerNode() {
  {
    // An install deploy.sh had to roll back becomes one of the site's own tickets.
    const { fileDeployEvents } = await import('./lib/tickets/deploy-events');
    void fileDeployEvents().then((n) => { if (n) console.log(`Filed ${n} rolled-back install(s) as tickets`); }, () => {});

    // Nightly data backups (settings live in the admin page).
    const { startBackupScheduler } = await import('./lib/backup');
    startBackupScheduler();

    // Recordings that were being turned into text carry on after a restart, without waiting for
    // someone to open their notebook; checked again every few minutes in case one was missed.
    if (!(global as { _transcriptsResuming?: boolean })._transcriptsResuming) {
      (global as { _transcriptsResuming?: boolean })._transcriptsResuming = true;
      const resume = async () => {
        const { resumeAllTranscripts } = await import('./lib/notes/transcripts');
        const resumed = await resumeAllTranscripts().catch((error) => { console.error('Resuming transcripts failed', error); return 0; });
        if (resumed) console.log(`Transcripts waiting: ${resumed}`);
      };
      // Not straight away: the site answers its first pages before the model starts loading.
      setTimeout(() => void resume(), 30_000).unref();
      setInterval(() => void resume(), 10 * 60_000).unref();
    }

    // Wishlist prices are re-read once a day: looked at hourly, run when 23 hours have passed.
    if (!(global as { _wishlistPricesStarted?: boolean })._wishlistPricesStarted) {
      (global as { _wishlistPricesStarted?: boolean })._wishlistPricesStarted = true;
      const checkPrices = async () => {
        const { runDailyCheckIfDue } = await import('./lib/wishlist/prices');
        await runDailyCheckIfDue(); // catches its own errors
      };
      setTimeout(() => void checkPrices().catch(() => {}), 2 * 60_000).unref();
      setInterval(() => void checkPrices().catch(() => {}), 60 * 60_000).unref();
    }

    // Notifications: who should hear what, looked at every minute.
    const { startReminders } = await import('./lib/push/schedule');
    startReminders();

    // Temperature, memory and CPU use once a minute, for /stats.
    const { startStatsCollector } = await import('./lib/stats-collector');
    startStatsCollector();
  }
}
