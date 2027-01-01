'use client';

import { useEffect, useRef } from 'react';
import { CircleAlert, RotateCcw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/utils';

export type ErrorBoundaryProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

type ErrorStateProps =
  | { kind: 'not-found' }
  | { kind: 'error'; reset: () => void; digest?: string };

const focus = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring';
const link = cn('inline-flex min-h-12 items-center justify-center rounded-md px-5 font-medium', focus);
const primary = 'bg-primary-hover text-primary-foreground hover:underline underline-offset-4';
const secondary = 'border border-input bg-card text-foreground hover:bg-secondary';

export function ErrorState(props: ErrorStateProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const missing = props.kind === 'not-found';
  const digest = !missing && props.digest;

  useEffect(() => {
    heading.current?.focus();
  }, []);

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-5 py-12 text-center text-foreground">
      <div className="mb-10 flex items-center gap-2 text-lg font-bold tracking-tight">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-primary text-primary-foreground">
          <ShieldCheck aria-hidden="true" size={20} />
        </span>
        Skillforge
      </div>
      {missing ? (
        <span aria-hidden="true" className="text-8xl font-bold tracking-tighter text-primary">404</span>
      ) : (
        <CircleAlert aria-hidden="true" className="text-primary" size={64} strokeWidth={1.5} />
      )}
      <h1 ref={heading} tabIndex={-1} className={cn('mt-6 rounded text-3xl font-bold sm:text-4xl', focus)}>
        {missing ? 'Page not found' : 'We couldn’t load this page'}
      </h1>
      <p className="mt-4 max-w-md text-base leading-relaxed">
        {missing
          ? 'Check the address or go to your dashboard to pick up where you left off.'
          : 'Try loading the page again, or open your dashboard or profile to continue.'}
      </p>
      {digest && /^[a-zA-Z0-9_-]{1,64}$/.test(digest) && (
        <p className="mt-3 max-w-full break-all text-sm">Error reference <code>{digest}</code></p>
      )}
      {/* A full navigation works even when the root layout or client router has failed. */}
      <div className="mt-8 flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
        {!missing && (
          <Button type="button" size="lg" className={cn('gap-2', primary, focus)} onClick={props.reset}>
            <RotateCcw aria-hidden="true" size={18} />
            Try again
          </Button>
        )}
        <a href="/dashboard/" className={cn(link, missing ? primary : secondary)}>Dashboard</a>
        {missing ? (
          <a href="/" className={cn(link, secondary)}>Home</a>
        ) : (
          <a href="/profile/" className={cn(link, secondary)}>Profile</a>
        )}
      </div>
    </main>
  );
}
