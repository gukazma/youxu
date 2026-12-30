import { ipcRenderer } from 'electron';

addEventListener('DOMContentLoaded', () => {
  const box = document.getElementById('box')!, tip = document.getElementById('tip')!;
  ipcRenderer.on('image', (_e, url: string) => { document.body.style.backgroundImage = `url(${url})`; });
  let from: { x: number; y: number } | null = null;
  const rect = (e: MouseEvent) => ({ x: Math.min(from!.x, e.clientX), y: Math.min(from!.y, e.clientY), width: Math.abs(e.clientX - from!.x), height: Math.abs(e.clientY - from!.y) });
  addEventListener('mousedown', (e) => { if (e.button) return void ipcRenderer.send('region', null); from = { x: e.clientX, y: e.clientY }; tip.hidden = true; });
  addEventListener('mousemove', (e) => { if (!from) return; const r = rect(e); Object.assign(box.style, { display: 'block', left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`, height: `${r.height}px` }); });
  addEventListener('mouseup', (e) => { if (from) ipcRenderer.send('region', rect(e)); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') ipcRenderer.send('region', null); if (e.key === 'Enter') ipcRenderer.send('region', { x: 0, y: 0, width: innerWidth, height: innerHeight }); });
});
