import type { Metadata, Viewport } from 'next';
import './globals.css';
import PageViewTracker from '@/components/PageViewTracker';

// Every page is rendered per request, because the scripts of a page are let through by a nonce that the middleware
// mints per request (src/middleware.ts): a page built ahead of time would carry no nonce, and the browser would
// refuse every one of its scripts. (That is what left the dashboard blank.)
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Framework Labs',
  description: 'Learn architecture by building it.',
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f4f6fb' },
    { media: '(prefers-color-scheme: dark)', color: '#0c1020' },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <PageViewTracker />
        {children}
      </body>
    </html>
  );
}
