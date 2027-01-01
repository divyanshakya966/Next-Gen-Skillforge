import { ErrorState } from '@/components/ui/error-state';

export const metadata = { title: 'Page not found | Skillforge' };

export default function NotFound() {
  return <ErrorState kind="not-found" />;
}
