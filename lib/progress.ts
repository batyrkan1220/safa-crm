'use client';
/**
 * Ұзақ әрекеттердің ортақ прогресі (массовый әрекет, импорт, хабар тарату).
 * Әрекет startJob() арқылы басталады, ProgressHost экранның төменгі оң жағында пайызбен көрсетеді.
 */
import { useSyncExternalStore } from 'react';

export interface Job {
  id: string;
  title: string;
  done: number;
  total: number;
  status: 'run' | 'ok' | 'error';
  message?: string;
  startedAt: number;
}

let jobs: Job[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function patch(id: string, p: Partial<Job>) {
  jobs = jobs.map((j) => (j.id === id ? { ...j, ...p } : j));
  emit();
}

export function dismissJob(id: string) {
  jobs = jobs.filter((j) => j.id !== id);
  emit();
}

export function startJob(title: string, total: number) {
  const id = Math.random().toString(36).slice(2);
  jobs = [...jobs, { id, title, done: 0, total: Math.max(0, total), status: 'run', startedAt: Date.now() }];
  emit();
  return {
    /** Орындалған саны (абсолютті) */
    set: (done: number) => patch(id, { done }),
    /** Орындалғанға қосу */
    add: (n: number) => {
      const j = jobs.find((x) => x.id === id);
      if (j) patch(id, { done: Math.min(j.total, j.done + n) });
    },
    finish: (message?: string) => {
      const j = jobs.find((x) => x.id === id);
      patch(id, { status: 'ok', done: j?.total ?? 0, message });
      setTimeout(() => dismissJob(id), 5000);
    },
    fail: (message: string) => patch(id, { status: 'error', message }),
  };
}

export function useJobs() {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => jobs,
    () => jobs,
  );
}

/** Қате туралы қызыл хабар (прогресс карточкасы түрінде, төменгі оң жақта) */
export function notifyError(message: string) {
  // Сақталмай қалған әрекет журналға да жазылады
  import('./errorReporter').then((m) => m.reportError(message, { area: 'save' })).catch(() => {});
  const id = Math.random().toString(36).slice(2);
  jobs = [...jobs, { id, title: 'Не удалось сохранить', done: 0, total: 0, status: 'error', message, startedAt: Date.now() }];
  emit();
  setTimeout(() => dismissJob(id), 12000);
}
