'use client';
/**
 * amoCRM-дегідей растау терезесі (браузердің жүйелік confirm() орнына).
 * Қолданылуы: if (!(await amoConfirm('Удалить?'))) return;
 */
export function amoConfirm(message: string, okText = 'Подтвердить', danger = true): Promise<boolean> {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'fixed inset-0 z-[100] flex items-start justify-center bg-black/40 pt-[18vh]';
    const box = document.createElement('div');
    box.className = 'w-[420px] max-w-[92vw] rounded bg-white p-6 text-amo-text shadow-2xl';
    const text = document.createElement('div');
    text.className = 'mb-6 text-[15px] leading-snug';
    text.textContent = message; // textContent — HTML инъекциясы жоқ
    const row = document.createElement('div');
    row.className = 'flex items-center gap-3';
    const ok = document.createElement('button');
    ok.className = 'rounded px-5 py-2 text-sm font-semibold text-white ' + (danger ? 'bg-red-500 hover:bg-red-600' : 'bg-amo-blue hover:opacity-90');
    ok.textContent = okText;
    const cancel = document.createElement('button');
    cancel.className = 'px-3 py-2 text-sm text-amo-muted hover:text-amo-text';
    cancel.textContent = 'Отмена';
    row.append(ok, cancel);
    box.append(text, row);
    wrap.append(box);
    const done = (v: boolean) => {
      document.removeEventListener('keydown', onKey);
      wrap.remove();
      resolve(v);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') done(false);
      if (e.key === 'Enter') done(true);
    };
    ok.onclick = () => done(true);
    cancel.onclick = () => done(false);
    wrap.onclick = (e) => e.target === wrap && done(false);
    document.addEventListener('keydown', onKey);
    document.body.append(wrap);
    ok.focus();
  });
}
