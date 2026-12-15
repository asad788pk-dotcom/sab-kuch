import './globals.css';
import { LangGate } from '@/components/Lang';
import { PhoneTables } from '@/components/PhoneTables';
import { ViewModeApply } from '@/components/ViewMode';
export const metadata = {
  title: 'SAB KUCH pharmacy panel',
  // Phone: "Add to Home screen" opens it full screen with its own icon (icon.png, apple-icon.png, manifest.ts).
  appleWebApp: { capable: true, title: 'SK Partner', statusBarStyle: 'default' as const },
};
export const viewport = { themeColor: '#241a3a' };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&family=Noto+Naskh+Arabic:wght@400;600;700&display=swap" rel="stylesheet" />
      </head>
      <body><LangGate>{children}</LangGate><PhoneTables /><ViewModeApply /></body>
    </html>
  );
}
