'use client';

import { useEffect } from 'react';
import { ErrorState, type ErrorBoundaryProps } from '@/components/ui/error-state';
import './globals.css';

export default function GlobalError({ error, reset }: ErrorBoundaryProps) {
  // This boundary replaces the root layout, including its theme initialization.
  useEffect(() => {
    try {
      const dark = localStorage.getItem('theme-mode') === 'dark';
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      document.documentElement.classList.toggle('dark', dark);
    } catch {
      // The default light palette also works without storage.
    }
  }, []);

  return (
    <html lang="en" data-theme="light">
      <head><title>Page unavailable | Skillforge</title></head>
      <body className="font-sans antialiased">
        <ErrorState kind="error" digest={error.digest} reset={reset} />
      </body>
    </html>
  );
}
