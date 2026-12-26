'use client';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { groupUserOptions } from '@/lib/userGroups';
import { useEffect, useRef, useState } from 'react';

export function Button({
  variant = 'default',
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' | 'danger' | 'link' | 'ghost' }) {
  return (
    <button
      {...props}
      className={clsx(
        'inline-flex min-h-[36px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-4 py-1.5 text-sm font-semibold transition active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50',
        variant === 'primary' && 'bg-amo-blue text-white shadow-sm shadow-amo-blue/30 hover:brightness-110',
        variant === 'default' && 'border border-amo-border bg-white text-amo-text hover:border-amo-blue/60 hover:bg-gray-50',
        variant === 'danger' && 'bg-red-500 text-white shadow-sm shadow-red-500/30 hover:bg-red-600',
        variant === 'link' && '!min-h-0 px-0 py-0 font-normal text-amo-link hover:underline',
        variant === 'ghost' && 'text-amo-muted hover:bg-gray-100 hover:text-amo-text',
        className,
      )}
    />
  );
}

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={clsx(
        'h-9 w-full rounded-lg border border-amo-border bg-white px-3 text-sm outline-none transition placeholder:text-amo-muted/70 hover:border-amo-text/25 focus:border-amo-blue',
        props.className,
      )}
    />
  );
}

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={clsx(
        'w-full rounded-lg border border-amo-border bg-white px-3 py-2 text-sm outline-none transition placeholder:text-amo-muted/70 hover:border-amo-text/25 focus:border-amo-blue',
        props.className,
      )}
    />
  );
}

export function Select({
  options,
  placeholder,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & { options: [string | number, string][]; placeholder?: string }) {
  return (
    <select
      {...props}
      className={clsx(
        'h-9 w-full cursor-pointer rounded-lg border border-amo-border bg-white px-2.5 text-sm outline-none transition hover:border-amo-text/25 focus:border-amo-blue',
        props.className,
      )}
    >
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {(() => {
        const g = groupUserOptions(options);
        const opt = ([v, l]: [string | number, string]) => <option key={String(v)} value={v}>{l}</option>;
        return g ? g.map((x, i) => (x.name ? <optgroup key={i} label={x.name}>{x.items.map(opt)}</optgroup> : x.items.map(opt))) : options.map(opt);
      })()}
    </select>
  );
}

export function Checkbox({ label, ...props }: React.InputHTMLAttributes<HTMLInputElement> & { label?: React.ReactNode }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
      <input type="checkbox" {...props} className="h-4 w-4 accent-amo-blue" />
      {label}
    </label>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="inline-flex items-center gap-2 text-sm">
      <span className={clsx('relative h-5 w-9 rounded-full transition', checked ? 'bg-amo-blue' : 'bg-gray-300')}>
        <span className={clsx('absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition', checked ? 'left-4' : 'left-0.5')} />
      </span>
      {label}
    </button>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  width = 560,
}: {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  children: React.ReactNode;
  width?: number;
}) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  const node = (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto whitespace-normal bg-slate-900/45 p-3 backdrop-blur-[2px] text-left font-normal normal-case sm:p-6" onMouseDown={onClose}>
      <div className="modal-pop mt-6 max-w-full rounded-xl border border-amo-border bg-white p-4 shadow-2xl sm:mt-10 sm:p-6" style={{ width }} onMouseDown={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-[17px] font-semibold tracking-tight">{title}</h3>
          <button onClick={onClose} title="Закрыть" className="-mr-1 flex h-8 w-8 items-center justify-center rounded-lg text-2xl leading-none text-amo-muted transition hover:bg-gray-100 hover:text-amo-text">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
  return typeof document === 'undefined' ? node : createPortal(node, document.body);
}

export function Dropdown({
  trigger,
  children,
  align = 'right',
  className,
}: {
  trigger: React.ReactNode;
  children: React.ReactNode | ((close: () => void) => React.ReactNode);
  align?: 'left' | 'right';
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const close = () => setOpen(false);
  const [up, setUp] = useState(false);
  return (
    <div className={clsx('relative', className)} ref={ref}>
      <div
        onClick={() => {
          // Экранның төменгі жағында болса — мәзір жоғары ашылады (amo-дағыдай)
          const r = ref.current?.getBoundingClientRect();
          setUp(!!r && window.innerHeight - r.bottom < 260 && r.top > 260);
          setOpen((o) => !o);
        }}
      >
        {trigger}
      </div>
      {open && (
        <div
          className={clsx(
            'absolute z-40 min-w-[200px] rounded border border-amo-border bg-white py-1 text-amo-text shadow-lg',
            up ? 'bottom-full mb-1' : 'mt-1',
            align === 'right' ? 'right-0' : 'left-0',
          )}
        >
          {typeof children === 'function' ? children(close) : children}
        </div>
      )}
    </div>
  );
}

export function MenuItem({ onClick, children, danger }: { onClick?: () => void; children: React.ReactNode; danger?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={clsx('block w-full px-4 py-2 text-left text-sm hover:bg-gray-100', danger ? 'text-red-600' : 'text-amo-text')}
    >
      {children}
    </button>
  );
}

export function StagePill({ name, color }: { name: string; color: string }) {
  return (
    <span className="stage-chip inline-block max-w-full truncate rounded-md px-2 py-0.5 text-[12px] font-semibold" style={{ background: color }}>
      {name}
    </span>
  );
}

export function Avatar({ name, size = 32, url }: { name: string; size?: number; url?: string | null }) {
  const initials = name
    .split(' ')
    .map((s) => s[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  // Фото сілтемесі ескірсе (мессенджер сілтемелері уақытша) — бас әріптер көрсетіледі
  const [broken, setBroken] = useState(false);
  if (url && !broken) return <img src={url} alt="" onError={() => setBroken(true)} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />;
  return (
    <span
      className="inline-flex items-center justify-center rounded-full bg-sky-200 text-xs font-bold text-sky-900"
      style={{ width: size, height: size }}
    >
      {initials || '?'}
    </span>
  );
}

export function Tabs({ tabs, value, onChange, dark }: { tabs: [string, string][]; value: string; onChange: (v: string) => void; dark?: boolean }) {
  return (
    <div className="flex gap-5">
      {tabs.map(([k, l]) => (
        <button
          key={k}
          onClick={() => onChange(k)}
          className={clsx(
            'border-b-2 pb-1 text-sm font-semibold',
            value === k
              ? dark
                ? 'border-white text-white'
                : 'border-amo-blue text-amo-text'
              : dark
                ? 'border-transparent text-white/50 hover:text-white'
                : 'border-transparent text-amo-muted hover:text-amo-text',
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

export function TopBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="page-head sticky top-0 z-30 flex h-16 items-center gap-4 border-b border-amo-border bg-white px-6">{children}</div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="py-16 text-center text-sm text-amo-muted">{children}</div>;
}

export function Card({
  title,
  children,
  className,
  actions,
  description,
  titleExtra,
}: {
  title?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  actions?: React.ReactNode;
  /** amo-дағыдай тақырып астындағы сұр түсіндірме */
  description?: React.ReactNode;
  /** тақырыптың жанындағы элемент (мысалы, ауыстырғыш) */
  titleExtra?: React.ReactNode;
}) {
  return (
    <div className={clsx('rounded-xl border border-amo-border bg-amo-panel p-6 shadow-[0_1px_2px_rgba(16,24,40,0.04)]', className)}>
      {(title || actions) && (
        <div className={clsx('flex items-start justify-between gap-4', description ? 'mb-1' : 'mb-4')}>
          <h3 className="flex items-center gap-3 text-[16px] font-semibold tracking-tight text-amo-text">
            {title}
            {titleExtra}
          </h3>
          {actions}
        </div>
      )}
      {description && <div className="mb-4 max-w-4xl text-sm text-amo-muted">{description}</div>}
      {children}
    </div>
  );
}

export function Field({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12.5px] font-medium text-amo-muted">{label}</span>
      {children}
    </label>
  );
}

export function useToast() {
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 3500);
    return () => clearTimeout(t);
  }, [msg]);
  const node = msg ? (
    <div
      className={clsx(
        'fixed bottom-6 left-1/2 z-[60] -translate-x-1/2 rounded-lg px-4 py-2.5 text-sm font-medium text-white shadow-xl',
        msg.error ? 'bg-red-600' : 'bg-gray-800',
      )}
    >
      {msg.text}
    </div>
  ) : null;
  return { toast: (text: string, error?: boolean) => setMsg({ text, error }), toastNode: node };
}

/** Нативті <select> ішіне қолданушыларды отдел бойынша (optgroup) шығару */
export function UserOptions({ users }: { users: { id: string; full_name: string }[] }) {
  const opts = users.map((p) => [p.id, p.full_name] as [string, string]);
  const g = groupUserOptions(opts);
  const opt = ([v, l]: [string, string]) => <option key={v} value={v}>{l}</option>;
  return <>{g ? g.map((x, i) => (x.name ? <optgroup key={i} label={x.name}>{x.items.map(opt)}</optgroup> : x.items.map(opt))) : opts.map(opt)}</>;
}
