import type { Metadata } from 'next';
import Link from 'next/link';
import './download.css';

// Where the installer lives: the "windows-latest" release, rebuilt by .github/workflows/desktop.yml.
const INSTALLER = 'https://github.com/snaplpe/framework-labs/releases/download/windows-latest/Framework-Labs-Setup.exe';

export const metadata: Metadata = {
  title: 'Download for Windows · Framework Labs',
  description: 'Install Framework Labs, including the 3D Lab, on a Windows computer. It runs as its own app and needs no internet.',
};

export default function DownloadPage() {
  return (
    <main className="dl">
      <div className="dl-card">
        <p className="dl-eyebrow">Framework Labs</p>
        <h1>Get the Windows app</h1>
        <p className="dl-lead">
          The whole of Framework Labs, including the 3D Lab with every place, structure, sound and disaster, installed on your
          own computer. It opens as its own app and works without the internet.
        </p>

        <a className="dl-button" href={INSTALLER} download>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M12 3v12M7 10l5 5 5-5M5 20h14" />
          </svg>
          Download for Windows
        </a>
        <p className="dl-meta">Windows 10 or 11, 64-bit &middot; about 1 GB &middot; free</p>

        <ol className="dl-steps">
          <li><strong>Download</strong> the file above and open it.</li>
          <li>
            If Windows says <em>&ldquo;Windows protected your PC&rdquo;</em>, press <strong>More info</strong>, then <strong>Run anyway</strong>.
            The app is new and not yet signed with a paid certificate, so Windows warns about every new program.
          </li>
          <li>It installs in a minute and puts <strong>Framework Labs</strong> on your desktop and in the Start menu.</li>
        </ol>

        <p className="dl-note">
          Your saved projects stay on your computer. Phones, tablets and Mac can still use the website in a browser.
        </p>
        <p className="dl-back"><Link href="/create">Open the 3D Lab in the browser instead</Link></p>
      </div>
    </main>
  );
}
