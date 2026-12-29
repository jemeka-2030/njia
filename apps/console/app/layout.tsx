import type { Metadata } from 'next';
import '@njia/design-tokens/css/wayline.css';
import './globals.css';
import { Nav } from '../components/nav';

export const metadata: Metadata = {
  title: 'Njia · console',
  description: 'Operations console for the Njia platform core: the live wall, the incident room, the driver desk, the money desk and the audit viewer.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-nj-theme="mochana">
      <body>
        <Nav />
        <main>{children}</main>
        <footer>Styled by the generated Wayline tokens · data is polled, never pushed, until the real-time console phase</footer>
      </body>
    </html>
  );
}
