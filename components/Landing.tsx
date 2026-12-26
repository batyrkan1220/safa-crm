'use client';
import Link from 'next/link';
import { useState } from 'react';
import { CHANNEL_PRICE, PRICE_TIERS, isCustom, seatMonthly, seatRate } from '@/lib/pricing';
import { BrandLogo, BrandMark } from './Brand';
import { RecentCompaniesCard, useRecentCompanies } from './RecentCompanies';
import { companyUrl } from '@/lib/lastCompany';

type Plan = { code: string; name: string; price: number; max_users: number | null; max_storage_mb: number | null; description: string | null };

const money = (v: number) => `${Math.round(v).toLocaleString('ru-RU')} ₸`;

const FEATURES: [string, string, string][] = [
  ['📊', 'Воронка продаж', 'Сделки, этапы, задачи и напоминания. Перетаскивайте карточки — менеджер всегда знает, что делать дальше.'],
  ['💬', 'WhatsApp и Instagram в одном окне', 'Все переписки команды в общем inbox. Новые обращения сами становятся сделками, ничего не теряется.'],
  ['📞', 'Телефония uCall в браузере', 'Звонки прямо из карточки клиента, запись разговоров, история звонков и итог разговора в сделке.'],
  ['🤖', 'Salesbot и автоматизации', 'Автоответы, распределение заявок, смена этапов и задачи по триггерам — без программистов.'],
  ['📈', 'Аналитика и KPI', 'Рабочий стол руководителя: план, конверсия, рейтинг менеджеров, источники сделок.'],
  ['🔄', 'Переезд из amoCRM и Битрикс24', 'Перенесём сделки, контакты и историю. Начните работать в uCRM уже на следующий день.'],
];

const FAQ: [string, string][] = [
  ['Как считается стоимость?', 'Вы платите только за нужное количество пользователей — без готовых пакетов. Чем больше пользователей, тем дешевле каждый: 1–10 — 3 800 ₸, 11–50 — 3 500 ₸, 51–100 — 3 000 ₸ в месяц, более 100 — по договорённости. WhatsApp-номер и линия телефонии — 5 000 ₸ в месяц за каждый. Все функции доступны всем.'],
  ['Есть ли бесплатный период?', 'Да, 14 дней бесплатно со всеми функциями. Карта не нужна.'],
  ['Где хранятся данные?', 'На собственных серверах в Казахстане. Каждая компания работает на своём адресе: ваша-компания.ucrm.kz.'],
  ['Можно добавить пользователей позже?', 'Да, в любой момент в разделе «Настройки → Мой тариф». Данные и настройки сохраняются.'],
];

export function Landing({ plans }: { plans: Plan[] }) {
  void plans;
  const [calc, setCalc] = useState(10);
  const [wa, setWa] = useState(1);
  const [lines, setLines] = useState(1);
  const total = seatMonthly(calc) + (wa + lines) * CHANNEL_PRICE;
  const [recent] = useRecentCompanies();
  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Шапка */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#0b1220]/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-5">
          <BrandLogo size={34} light />
          <nav className="ml-6 hidden gap-6 text-sm text-white/75 md:flex">
            <a href="#features" className="hover:text-white">Возможности</a>
            <a href="#pricing" className="hover:text-white">Тарифы</a>
            <a href="#faq" className="hover:text-white">Вопросы</a>
          </nav>
          <div className="flex-1" />
          {recent[0] ? (
            <a href={companyUrl(recent[0].s)} className="max-w-[240px] truncate rounded-lg border border-white/20 px-3.5 py-2 text-sm font-semibold text-white hover:bg-white/10">Войти в {recent[0].n} →</a>
          ) : (
            <Link href="/login" className="text-sm font-medium text-white/85 hover:text-white">Войти</Link>
          )}
          <Link href="/signup" className="rounded-lg bg-[#2563eb] px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-blue-600/30 hover:bg-[#3b82f6]">Создать компанию</Link>
        </div>
      </header>

      {/* Бұрын кірген адамға — өз компаниясына кіру (басқа жаққа кетіп қалмасын) */}
      {recent.length > 0 && (
        <div className="bg-[#0b1220] px-5 pt-6">
          <RecentCompaniesCard title="С возвращением! Войдите в свою компанию" className="mx-auto max-w-xl" />
        </div>
      )}

      {/* Hero */}
      <section className="relative overflow-hidden bg-[#0b1220] text-white">
        <div className="pointer-events-none absolute -right-40 -top-40 h-[520px] w-[520px] rounded-full bg-blue-600/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-52 -left-40 h-[480px] w-[480px] rounded-full bg-sky-500/20 blur-3xl" />
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 py-20 md:grid-cols-[1.1fr_1fr] md:py-28">
          <div>
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-sky-200">🇰🇿 CRM для отделов продаж Казахстана</div>
            <h1 className="text-4xl font-extrabold leading-[1.1] tracking-tight md:text-[56px]">
              Продажи <span className="bg-gradient-to-r from-sky-300 to-blue-400 bg-clip-text text-transparent">под контролем</span>
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-slate-300">
              Сделки, WhatsApp-чаты, телефония и аналитика — в одном окне. Менеджеры отвечают быстрее, руководитель видит каждую заявку.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/signup" className="rounded-xl bg-[#2563eb] px-6 py-3.5 font-semibold text-white shadow-xl shadow-blue-600/40 transition hover:bg-[#3b82f6]">Попробовать 14 дней бесплатно</Link>
              <a href="#pricing" className="rounded-xl border border-white/20 px-6 py-3.5 font-semibold text-white/90 transition hover:bg-white/10">Смотреть тарифы</a>
            </div>
            <div className="mt-6 text-sm text-slate-400">Без карты · Все функции · Переезд из amoCRM и Битрикс24</div>
          </div>
          {/* Интерфейс макеті */}
          <div className="relative hidden md:block">
            <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-3 shadow-2xl backdrop-blur">
              <div className="mb-3 flex items-center gap-2 px-1">
                <BrandMark size={22} />
                <span className="text-xs text-white/60">safa.ucrm.kz · Воронка</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[['Новая', '#38bdf8', 3], ['Консультация', '#a78bfa', 2], ['Решение', '#34d399', 2]].map(([n, c, k]) => (
                  <div key={String(n)} className="rounded-xl bg-white/[0.05] p-2">
                    <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-white/80"><span className="h-2 w-2 rounded-full" style={{ background: String(c) }} />{n}</div>
                    {Array.from({ length: Number(k) }).map((_, i) => (
                      <div key={i} className="mb-2 rounded-lg bg-white p-2 shadow">
                        <div className="h-2 w-3/4 rounded bg-blue-500/80" />
                        <div className="mt-1.5 h-1.5 w-1/2 rounded bg-slate-300" />
                        <div className="mt-2 rounded bg-slate-100 p-1"><div className="h-1.5 w-5/6 rounded bg-slate-300" /></div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
            <div className="absolute -bottom-6 -left-8 flex items-center gap-3 rounded-2xl bg-white p-3 pr-5 text-slate-900 shadow-2xl">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500 text-white">📞</span>
              <div><div className="text-xs text-slate-500">Входящий звонок</div><div className="text-sm font-semibold">Клиент из WhatsApp · Сделка #66781</div></div>
            </div>
          </div>
        </div>
      </section>

      {/* Мүмкіндіктер */}
      <section id="features" className="mx-auto max-w-6xl px-5 py-20">
        <h2 className="text-center text-3xl font-bold tracking-tight md:text-4xl">Всё для отдела продаж</h2>
        <p className="mx-auto mt-3 max-w-2xl text-center text-slate-500">Никаких дополнительных модулей и доплат за каналы — всё включено в каждый тариф.</p>
        <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(([i, t, d]) => (
            <div key={t} className="rounded-2xl border border-slate-200 p-6 transition hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-lg hover:shadow-blue-900/5">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-xl">{i}</div>
              <div className="mt-4 text-lg font-semibold">{t}</div>
              <p className="mt-2 text-[15px] leading-relaxed text-slate-500">{d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Тарифтер */}
      <section id="pricing" className="bg-slate-50 py-20">
        <div className="mx-auto max-w-6xl px-5">
          <h2 className="text-center text-3xl font-bold tracking-tight md:text-4xl">Тарифы</h2>
          <p className="mx-auto mt-3 max-w-2xl text-center text-slate-500">Оплата за каждого пользователя — сколько нужно вам. Все функции включены. 14 дней бесплатно.</p>
          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PRICE_TIERS.map((x, i) => {
              const on = x === PRICE_TIERS.find((y) => y.upTo === null || calc <= y.upTo);
              return (
                <div key={x.label} className={'relative rounded-3xl border bg-white p-6 transition ' + (on ? 'border-blue-500 shadow-xl shadow-blue-900/10 ring-1 ring-blue-500' : 'border-slate-200')}>
                  {i === PRICE_TIERS.length - 2 && <span className="absolute -top-3 left-6 rounded-full bg-[#2563eb] px-3 py-1 text-xs font-bold tracking-wide text-white">ВЫГОДНЕЕ</span>}
                  <div className="text-sm font-medium text-slate-500">{x.label}</div>
                  <div className="mt-3 flex items-baseline gap-1">
                    <span className={x.custom ? 'text-[24px] font-extrabold leading-[51px] tracking-tight' : 'text-[34px] font-extrabold tracking-tight'}>{x.custom ? 'Индивидуально' : money(x.rate)}</span>
                  </div>
                  <div className="text-sm text-slate-500">{x.custom ? 'по договорённости' : 'за пользователя в месяц'}</div>
                </div>
              );
            })}
          </div>
          <div className="mx-auto mt-8 grid max-w-4xl gap-8 rounded-3xl border border-slate-200 bg-white p-7 md:grid-cols-2">
            <div>
              <div className="text-lg font-bold">Сколько у вас сотрудников?</div>
              <p className="mt-1 text-sm text-slate-500">Без готовых пакетов — платите ровно за столько пользователей, сколько нужно.</p>
              <div className="mt-5 flex items-center gap-3">
                <input type="range" min={1} max={200} value={Math.min(calc, 200)} onChange={(e) => setCalc(Number(e.target.value))} className="flex-1 accent-[#2563eb]" />
                <input type="number" min={1} max={10000} value={calc} onChange={(e) => setCalc(Math.max(1, Math.min(10000, Number(e.target.value) || 1)))} className="w-24 rounded-xl border border-slate-300 px-3 py-2 text-center font-semibold tabular-nums outline-none focus:border-blue-500" />
              </div>
              <div className="mt-5 grid grid-cols-2 gap-3">
                {([['WhatsApp-номера', wa, setWa], ['Линии телефонии', lines, setLines]] as [string, number, (v: number) => void][]).map(([label, v, set]) => (
                  <div key={label} className="rounded-xl border border-slate-200 p-3">
                    <div className="text-xs text-slate-500">{label} · {money(CHANNEL_PRICE)}/мес</div>
                    <div className="mt-1.5 flex items-center justify-between">
                      <button type="button" onClick={() => set(Math.max(0, v - 1))} className="h-8 w-8 rounded-lg bg-slate-100 text-lg font-semibold hover:bg-slate-200">−</button>
                      <span className="font-bold tabular-nums">{v}</span>
                      <button type="button" onClick={() => set(Math.min(50, v + 1))} className="h-8 w-8 rounded-lg bg-slate-100 text-lg font-semibold hover:bg-slate-200">+</button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-6 space-y-2.5 text-[15px]">
                {['Все функции uCRM', 'Salesbot, аналитика, KPI и API', 'Помощь с переездом'].map((f) => (
                  <div key={f} className="flex gap-2.5"><span className="mt-0.5 text-blue-600">✓</span>{f}</div>
                ))}
              </div>
            </div>
            <div className="flex flex-col justify-between rounded-2xl bg-slate-50 p-6">
              <div className="space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-slate-500">Пользователей</span><b className="tabular-nums">{calc}</b></div>
                <div className="flex justify-between"><span className="text-slate-500">Цена за пользователя</span><b className="tabular-nums">{isCustom(calc) ? 'индивидуально' : money(seatRate(calc))}</b></div>
                {wa > 0 && <div className="flex justify-between"><span className="text-slate-500">WhatsApp-номера</span><b className="tabular-nums">{wa} × {money(CHANNEL_PRICE)}</b></div>}
                {lines > 0 && <div className="flex justify-between"><span className="text-slate-500">Линии телефонии</span><b className="tabular-nums">{lines} × {money(CHANNEL_PRICE)}</b></div>}
              </div>
              <div className="mt-5 border-t border-slate-200 pt-4">
                <div className="text-sm text-slate-500">Итого в месяц</div>
                <div className={isCustom(calc) ? 'text-[28px] font-extrabold leading-[60px] tracking-tight' : 'text-[40px] font-extrabold tracking-tight tabular-nums'}>{isCustom(calc) ? 'По договорённости' : money(total)}</div>
              </div>
              <Link href="/signup" className="mt-5 rounded-xl bg-[#2563eb] py-3 text-center font-semibold text-white transition hover:bg-[#3b82f6]">Начать бесплатно — 14 дней</Link>
            </div>
          </div>
          <p className="mt-8 text-center text-sm text-slate-500">Нужен свой сервер или особые условия? Напишите нам — подберём.</p>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto max-w-3xl px-5 py-20">
        <h2 className="text-center text-3xl font-bold tracking-tight">Вопросы и ответы</h2>
        <div className="mt-10 divide-y divide-slate-200 rounded-2xl border border-slate-200">
          {FAQ.map(([q, a]) => (
            <details key={q} className="group p-5">
              <summary className="flex cursor-pointer list-none items-center justify-between font-semibold">{q}<span className="text-slate-400 transition group-open:rotate-45">＋</span></summary>
              <p className="mt-3 leading-relaxed text-slate-600">{a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="mx-auto max-w-6xl px-5 pb-20">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0b1220] via-[#0f1f45] to-[#1d4ed8] px-8 py-14 text-center text-white">
          <h2 className="text-3xl font-bold tracking-tight md:text-4xl">Начните продавать больше уже сегодня</h2>
          <p className="mx-auto mt-3 max-w-xl text-slate-300">Создайте компанию за минуту — 14 дней со всеми функциями бесплатно.</p>
          <Link href="/signup" className="mt-8 inline-block rounded-xl bg-white px-7 py-3.5 font-semibold text-slate-900 shadow-xl transition hover:bg-blue-50">Создать компанию</Link>
        </div>
      </section>

      <footer className="border-t border-slate-200 py-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-5 text-sm text-slate-500">
          <BrandLogo size={26} />
          <div className="flex-1" />
          <span>© {new Date().getFullYear()} uCRM · ucrm.kz</span>
        </div>
      </footer>
    </div>
  );
}
