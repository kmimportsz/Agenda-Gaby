// Some embedded browsers expose Storage but reject even a read.
export function deviceStorage() {
  for (const name of ['localStorage','sessionStorage']) {
    try {
      const area = window[name];
      area.getItem('agenda-gaby-private-link');
      return area;
    } catch {}
  }
  return null;
}

export function deadline(ms) {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(()=>controller.abort(),ms);
  return controller.signal;
}
