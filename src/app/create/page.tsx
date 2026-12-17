import type { Metadata } from 'next';
import Lab from '@/components/lab/Lab';

// The Create section: the 3D Lab. It is a public page for now so it can be tested without signing in --
// it runs entirely in the browser and reads or writes no account data. When projects can be saved from
// here, saving is what will need a session, not opening the lab.
//
// Rendered per request because the CSP nonce is minted per request (see src/app/page.tsx).
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '3D Lab · Framework Labs',
  description: 'Drag real building parts onto a platform and watch live physics, bending stress, tension points and failure.',
};

export default function CreatePage() {
  return <Lab />;
}
