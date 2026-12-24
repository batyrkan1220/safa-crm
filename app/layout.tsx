import './globals.css';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';

export const metadata: Metadata = {
  title: { default: 'uCRM', template: '%s · uCRM' },
  description: 'uCRM — CRM для продаж: сделки, контакты, WhatsApp-чаты, телефония и аналитика в одном окне',
  applicationName: 'uCRM',
  openGraph: { title: 'uCRM', description: 'CRM для продаж: сделки, чаты, телефония и аналитика', siteName: 'uCRM', type: 'website' },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Тема cookie-ден серверде оқылады — бет жаңарғанда таңдау сақталады, жыпылықтамайды
  // Әдепкі — ашық (light); dark тек өзі таңдаса; auto — браузерде жүйе баптауы бойынша
  const dark = (await cookies()).get('crm-ui-theme')?.value === 'dark';
  return (
    <html lang="ru" className={dark ? 'theme-dark' : ''} suppressHydrationWarning>
      <head>
        {/* Заманауи, кириллицаға жақсы қаріп */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap&subset=cyrillic,cyrillic-ext" rel="stylesheet" />
        {/* Тақырып: light (әдепкі) / dark / auto — аккаунт панелінде ауыстырылады */}
        <script dangerouslySetInnerHTML={{ __html: "try{var t=localStorage.getItem('crm-ui-theme')||'light';var d=t==='dark'||(t==='auto'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('theme-dark',d);document.cookie='crm-ui-theme='+t+';path=/;max-age=31536000;samesite=lax'}catch(e){}" }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
