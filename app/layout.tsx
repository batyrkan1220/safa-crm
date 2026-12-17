import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'SAFA CRM',
  description: 'Сделки, контакты, чаттар, тапсырмалар, аналитика',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
