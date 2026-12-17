import './globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'SAFA CRM',
  description: 'Сделки, контакты, чаттар, тапсырмалар, аналитика',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('crm-theme')==='dark')document.documentElement.classList.add('theme-dark')}catch(e){}" }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
