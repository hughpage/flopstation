// Saving files: through the host page when this runs inside one, otherwise a normal browser download.
let host = null, ready = window.self === window.top;
const waiting = [];
window.claude?.use?.('downloads').then(d => { if (d) { host = d; ready = true; waiting.forEach(f => f()); } }).catch(() => {});
export const canSave = () => ready;
export const whenReady = f => waiting.push(f);
export async function saveFile(name, data) {
  const filename = name.replace(/[^\w.-]+/g, '-');
  if (host) { try { await host.save({ filename, data }); return true; } catch { return false; } }
  const a = Object.assign(document.createElement('a'), { href:URL.createObjectURL(new Blob([data], { type:'application/json' })), download:filename });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); return true;
}
