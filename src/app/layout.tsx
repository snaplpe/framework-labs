import type { Metadata, Viewport } from 'next';
import './globals.css';
import PageViewTracker from '@/components/PageViewTracker';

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
