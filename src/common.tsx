import { useEffect, useState, useCallback } from 'react';

export type Lang = 'ar' | 'en';

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback; // corrupted or blocked storage: recover with defaults
  }
}

export function save(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function useStored<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void, boolean] {
  const [value, setValue] = useState<T>(() => load(key, initial));
  const [ok, setOk] = useState(true);
  useEffect(() => { setOk(save(key, value)); }, [key, value]);
  const set = useCallback((v: T | ((p: T) => T)) => setValue(v as never), []);
  return [value, set, ok];
}

export function useLang(key: string): [Lang, (l: Lang) => void] {
  const [lang, setLang] = useStored<Lang>(key + ':lang', 'ar');
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);
  return [lang, setLang];
}

export function useTheme(key: string): ['dark' | 'light', () => void] {
  const [theme, setTheme] = useStored<'dark' | 'light'>(key + ':theme', 'dark');
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  return [theme, () => setTheme(theme === 'dark' ? 'light' : 'dark')];
}

export function uid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }

export function download(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
