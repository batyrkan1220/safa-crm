import type { Metadata, Viewport } from 'next';
import Script from 'next/script';
import { TgApp } from '@/components/tg/TgApp';

export const metadata: Metadata = { title: 'uCRM' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, maximumScale: 1, userScalable: false };

/** Telegram Mini App — uCRM мобильді нұсқасы (@ucrmkz_bot) */
export default function Page() {
  return (
    <>
      <Script src="https://telegram.org/js/telegram-web-app.js" strategy="afterInteractive" />
      <TgApp />
    </>
  );
}
