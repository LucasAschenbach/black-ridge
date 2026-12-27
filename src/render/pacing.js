// Pace GPU submissions on the display clock. Carry fractional refresh periods
// (e.g. 144 Hz -> 60 fps), but never queue extra frames after a long stall.
export function framePacer() {
  let rate, next, previous;
  return (now, fps) => {
    if (!fps || rate !== fps || now < previous) {
      rate = fps;
      next = now;
    }
    previous = now;
    if (!fps) return true;
    // Allow for sub-millisecond browser timestamp rounding at 60/120 Hz.
    if (now + 0.5 < next) return false;
    const period = 1000 / fps;
    next = (now - next >= period ? now : next) + period;
    return true;
  };
}
