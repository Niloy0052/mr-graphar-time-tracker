export function createInputActivityCounter() {
  let keyboardCount = 0;
  let mouseClickCount = 0;

  return {
    recordKeyboard() { keyboardCount += 1; },
    recordMouseClick() { mouseClickCount += 1; },
    snapshot() { return { keyboardCount, mouseClickCount }; },
    take() {
      const value = { keyboardCount, mouseClickCount };
      keyboardCount = 0;
      mouseClickCount = 0;
      return value;
    },
    restore(value = {}) {
      keyboardCount += Math.max(0, Number(value.keyboardCount) || 0);
      mouseClickCount += Math.max(0, Number(value.mouseClickCount) || 0);
    },
    reset() { keyboardCount = 0; mouseClickCount = 0; },
  };
}
