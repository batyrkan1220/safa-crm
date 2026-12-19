/** Мессенджер белгісі (amo imBox-тағыдай аватардың бұрышындағы кішкентай белгі) */
const META: Record<string, { bg: string; glyph: string; title: string }> = {
  whatsapp: { bg: '#25D366', glyph: 'W', title: 'WhatsApp' },
  whatsgroup: { bg: '#25D366', glyph: 'W', title: 'WhatsApp группа' },
  telegram: { bg: '#2AABEE', glyph: 'T', title: 'Telegram' },
  telegroup: { bg: '#2AABEE', glyph: 'T', title: 'Telegram группа' },
  instagram: { bg: '#E1306C', glyph: 'I', title: 'Instagram' },
  vk: { bg: '#0077FF', glyph: 'V', title: 'ВКонтакте' },
  avito: { bg: '#00AAFF', glyph: 'A', title: 'Авито' },
  viber: { bg: '#7360F2', glyph: 'V', title: 'Viber' },
  max: { bg: '#8A4BFF', glyph: 'M', title: 'MAX' },
  maxgroup: { bg: '#8A4BFF', glyph: 'M', title: 'MAX' },
  web: { bg: '#7f8ba4', glyph: '…', title: 'Онлайн-чат' },
};

export function MessengerIcon({ messenger, size = 16 }: { messenger?: string | null; size?: number }) {
  const m = META[messenger ?? ''] ?? META.web;
  if (messenger === 'whatsapp' || messenger === 'whatsgroup')
    return (
      <span title={m.title} className="inline-flex items-center justify-center rounded-full" style={{ width: size, height: size, background: m.bg }}>
        <svg viewBox="0 0 24 24" width={size * 0.68} height={size * 0.68} fill="white"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .3-3.4-.7-2.9-1.2-4.7-4.1-4.8-4.3-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.4.6-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1.1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.2.1.7-.2 1.2Z"/></svg>
      </span>
    );
  if (messenger === 'telegram' || messenger === 'telegroup')
    return (
      <span title={m.title} className="inline-flex items-center justify-center rounded-full" style={{ width: size, height: size, background: m.bg }}>
        <svg viewBox="0 0 24 24" width={size * 0.62} height={size * 0.62} fill="white"><path d="M21.5 4.3 2.9 11.5c-1.3.5-1.3 1.2-.2 1.5l4.8 1.5 1.8 5.6c.2.6.4.8.9.8.4 0 .6-.2.8-.4l2.5-2.4 5 3.7c.9.5 1.6.2 1.8-.9l3.3-15.4c.3-1.3-.5-1.9-1.4-1.5ZM8.3 13.9l9.8-6.2c.5-.3.9-.1.5.2l-8.1 7.3-.3 3.4-1.9-4.7Z"/></svg>
      </span>
    );
  return (
    <span title={m.title} className="inline-flex items-center justify-center rounded-full font-bold text-white" style={{ width: size, height: size, background: m.bg, fontSize: size * 0.55 }}>
      {m.glyph}
    </span>
  );
}
