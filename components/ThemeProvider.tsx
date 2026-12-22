'use client';

import { createContext, useCallback, useContext, useSyncExternalStore, ReactNode } from 'react';
import { THEME_KEY, type Theme } from '@/lib/theme';

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextType>({ theme: 'dark', toggleTheme: () => {} });

// <html data-theme> is what's shown. The script in <head> (lib/theme.ts) sets it and changes it with
// the device, so this follows the attribute. The server can't know it and draws as if it were dark.
const shown = (): Theme => (document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');
const watch = (changed: () => void) => {
  const observer = new MutationObserver(changed);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  return () => observer.disconnect();
};

export function ThemeProvider({ children }: { children: ReactNode }) {
  const theme = useSyncExternalStore(watch, shown, () => 'dark' as const);

  const toggleTheme = useCallback(() => {
    const next: Theme = shown() === 'dark' ? 'light' : 'dark';
    // Without storage it still changes, just not for next time.
    try { localStorage.setItem(THEME_KEY, next); } catch { /* private mode */ }
    document.documentElement.setAttribute('data-theme', next);
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
