// Added to a tablet's home screen, the wall opens full screen on the link it was added from.
// No start_url on purpose: a browser then uses the page's own address, which has the key in it.

const MANIFEST = {
  id: '/wall/screen',
  name: 'Wall screen',
  short_name: 'Wall',
  description: 'Dinner, chores and what’s coming, always on.',
  scope: '/wall/screen',
  display: 'fullscreen',
  background_color: '#12151b',
  theme_color: '#12151b',
  icons: [
    { src: '/icons/app-today-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icons/app-today-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  ],
};

export function GET() {
  return new Response(JSON.stringify(MANIFEST), { headers: { 'Content-Type': 'application/manifest+json' } });
}
