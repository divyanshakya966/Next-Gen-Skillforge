import { Sidebar } from '@/components/layout/sidebar';

export default function AppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <>
      <Sidebar />
      <main
        id="main-content"
        tabIndex={-1}
        className="md:pl-64 min-h-screen"
      >
        {children}
      </main>
    </>
  );
}
