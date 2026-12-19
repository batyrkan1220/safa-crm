/** Базаның техникалық қатесін пайдаланушыға түсінікті мәтінге айналдыру */
export function humanError(msg: string): string {
  if (/row-level security|permission denied/i.test(msg)) return 'Недостаточно прав для этого действия (проверьте права на этап или сделку)';
  if (/violates foreign key/i.test(msg)) return 'Связанная запись не найдена или используется';
  if (/Failed to fetch|NetworkError/i.test(msg)) return 'Нет соединения с сервером, попробуйте ещё раз';
  return msg;
}
