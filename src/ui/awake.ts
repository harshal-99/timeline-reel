/** Keeps the screen on until the returned function is called: a phone that locks itself stops the work. */
export function stayAwake(): () => void {
  let lock: WakeLockSentinel | null = null, over = false;
  const hold = async () => {
    if (over || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
    try {
      const got = await navigator.wakeLock.request('screen');
      if (over || (lock && !lock.released)) void got.release(); else lock = got;
    } catch { /* unsupported, or refused to save battery: the page still asks people to keep it open */ }
  };
  // the browser drops the lock whenever the page is hidden, so take it again on return
  document.addEventListener('visibilitychange', hold);
  void hold();
  return () => { over = true; document.removeEventListener('visibilitychange', hold); void lock?.release(); };
}
