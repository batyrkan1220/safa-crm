/**
 * Live жаңартуды шектеу: алғашқысы тез (first мс), келесілері кемінде every мс аралықпен.
 * Қойынды көрінбей тұрса — жаңартпайды, қайта ашылғанда бір рет жаңартады.
 */
export function liveThrottle(fn: () => unknown, every = 5000, first = 400) {
  let t: ReturnType<typeof setTimeout> | null = null;
  let last = 0;
  let dirty = false;
  let dead = false;
  const run = () => {
    t = null;
    if (dead) return;
    if (document.visibilityState !== 'visible') { dirty = true; return; }
    dirty = false;
    last = Date.now();
    fn();
  };
  return {
    /** Өзгеріс болды — кезекке қою */
    hit() {
      if (dead || t) return;
      t = setTimeout(run, Math.max(first, last + every - Date.now()));
    },
    /** Бірден (бет қайта ашылғанда, интернет қосылғанда) */
    now(ms = 100) {
      if (dead) return;
      if (t) clearTimeout(t);
      t = setTimeout(run, ms);
    },
    get dirty() { return dirty; },
    stop() { dead = true; if (t) clearTimeout(t); },
  };
}
