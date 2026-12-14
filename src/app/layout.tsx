import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'framework-labs',
  description: 'Supabase + Next.js starter',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}