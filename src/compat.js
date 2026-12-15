// A readable Storage can still reject writes (private mode, quota, policy).
// Never switch away from a readable store containing existing agenda data.
export function deviceStorage() {
  let readable=null;
  for (const name of ['localStorage','sessionStorage']) {
    try {
      const area=window[name];
      area.getItem('agenda-gaby-private-link');
      const existing=Object.keys(area).some(k=>k.startsWith('agenda-gaby'));
      readable=readable||area;
      const probe='__gaby_storage_probe__';
      try {
        const previous=area.getItem(probe);
        area.setItem(probe,'1');
        if(area.getItem(probe)!=='1') throw Error('Storage write rejected');
        if(previous===null) area.removeItem(probe); else area.setItem(probe,previous);
        return area;
      } catch {
        if(existing) return area;
      }
    } catch {}
  }
  return readable;
}

export function deadline(ms) {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const controller = new AbortController();
  setTimeout(()=>controller.abort(),ms);
  return controller.signal;
}
