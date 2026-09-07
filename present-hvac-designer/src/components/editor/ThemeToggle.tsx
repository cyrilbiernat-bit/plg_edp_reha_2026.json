'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';

export function ThemeToggle() {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const stored = window.localStorage.getItem('phd:theme');
    const isDark = stored === 'dark';
    setDark(isDark);
    document.documentElement.classList.toggle('dark', isDark);
  }, []);

  function toggle() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    window.localStorage.setItem('phd:theme', next ? 'dark' : 'light');
  }

  return (
    <Button variant="outline" size="icon" onClick={toggle} title="Thème clair / sombre">
      {dark ? '🌙' : '☀️'}
    </Button>
  );
}
