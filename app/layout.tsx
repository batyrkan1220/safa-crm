import './globals.css';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';

export const metadata: Metadata = {
  title: 'SAFA CRM',
  description: 'Сделки, контакты, чаттар, тапсырмалар, аналитика',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Тема cookie-ден серверде оқылады — бет жаңарғанда таңдау сақталады, жыпылықтамайды
  const light = (await cookies()).get('crm-theme')?.value === 'light';
  return (
    <html lang="ru" className={light ? '' : 'theme-dark'} suppressHydrationWarning>
      <head>
        {/* Заманауи, кириллицаға жақсы қаріп */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap&subset=cyrillic,cyrillic-ext" rel="stylesheet" />
        {/* Әдепкі — amo қараңғы тақырыбы; профильде «Светлая» таңдалса — ашық */}
        <script dangerouslySetInnerHTML={{ __html: "try{var t=localStorage.getItem('crm-theme');if(t){document.documentElement.classList.toggle('theme-dark',t!=='light');document.cookie='crm-theme='+t+';path=/;max-age=31536000;samesite=lax'}}catch(e){}" }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
