import './globals.css';
export const metadata = { title: 'SAB KUCH pharmacy panel' };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ur-Latn">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&display=swap" rel="stylesheet" />
      </head>
      <body>{children}</body>
    </html>
  );
}
