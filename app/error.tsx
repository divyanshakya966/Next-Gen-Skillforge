'use client';

import { ErrorState, type ErrorBoundaryProps } from '@/components/ui/error-state';

export default function PageError({ error, reset }: ErrorBoundaryProps) {
  return <ErrorState kind="error" digest={error.digest} reset={reset} />;
}
