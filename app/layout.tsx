import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'SAFA CRM',
  description: 'Сделки, контакты, чаттар, тапсырмалар, аналитика',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" className="theme-dark" suppressHydrationWarning>
      <head>
        {/* amoCRM-дағыдай қаріп */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=PT+Sans:ital,wght@0,400;0,700;1,400&display=swap&subset=cyrillic" rel="stylesheet" />
        {/* Әдепкі — amo қараңғы тақырыбы; профильде «Светлая» таңдалса — ашық */}
        <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('crm-theme')!=='light')document.documentElement.classList.add('theme-dark')}catch(e){document.documentElement.classList.add('theme-dark')}" }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
