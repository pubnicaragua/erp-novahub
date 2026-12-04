import { useEffect, useRef, useState } from 'react';

export type PartShift = Record<string, { x?: number; y?: number }>;

const PX_PER_MM = 96 / 25.4;

/**
 * Hoja (cheque o factura) en la que cada dato se arrastra con el mouse. El documento no ejecuta scripts:
 * los eventos se escuchan desde aquí y al soltar se informa cuántos milímetros se movió la parte.
 */
export function CheckDragEditor({ html, onMove, widthMm: WIDTH_MM = 216, heightMm: HEIGHT_MM = 279, title = 'Cheque: arrastre cada dato', scaleX = 1, scaleY = 1 }: { html: string; onMove: (part: string, dxMm: number, dyMm: number) => void; widthMm?: number; heightMm?: number; title?: string; scaleX?: number; scaleY?: number }) {
  // Si el diseño se estira para llenar el papel, el desplazamiento se convierte a milímetros del diseño.
  const sheetScale = useRef({ x: scaleX, y: scaleY });
  sheetScale.current = { x: scaleX, y: scaleY };
  const holder = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.6);
  const moveRef = useRef(onMove);
  moveRef.current = onMove;

  useEffect(() => {
    const fit = () => { if (holder.current?.clientWidth) setScale(Math.min(1, holder.current.clientWidth / (WIDTH_MM * PX_PER_MM))); };
    fit();
    const observer = new ResizeObserver(fit);
    if (holder.current) observer.observe(holder.current);
    return () => observer.disconnect();
  }, [WIDTH_MM]);

  const attach = (frame: HTMLIFrameElement) => {
    const doc = frame.contentDocument;
    if (!doc?.body) return;
    const style = doc.createElement('style');
    style.textContent = 'html,body{overflow:hidden}[data-part]{cursor:move;outline:0.3mm dashed rgba(22,101,52,.45);touch-action:none;user-select:none;min-height:3.5mm}[data-part].held{outline:0.5mm solid #166534;background:rgba(22,163,74,.12)}';
    doc.head.appendChild(style);
    let drag: { part: string; x: number; y: number; elements: HTMLElement[] } | null = null;
    doc.addEventListener('pointerdown', (event) => {
      const target = (event.target as HTMLElement).closest<HTMLElement>('[data-part]');
      if (!target) return;
      event.preventDefault();
      const part = target.dataset.part as string;
      drag = { part, x: event.clientX, y: event.clientY, elements: Array.from(doc.querySelectorAll<HTMLElement>(`[data-part="${part}"]`)) };
      drag.elements.forEach((element) => element.classList.add('held'));
      target.setPointerCapture?.(event.pointerId);
    });
    doc.addEventListener('pointermove', (event) => {
      if (!drag) return;
      const shift = `translate(${(event.clientX - drag.x) / sheetScale.current.x}px, ${(event.clientY - drag.y) / sheetScale.current.y}px)`;
      drag.elements.forEach((element) => { element.style.transform = shift; });
    });
    const drop = (event: PointerEvent) => {
      if (!drag) return;
      const { part, x, y, elements } = drag;
      drag = null;
      elements.forEach((element) => element.classList.remove('held'));
      const dx = Math.round(((event.clientX - x) / PX_PER_MM / sheetScale.current.x) * 10) / 10;
      const dy = Math.round(((event.clientY - y) / PX_PER_MM / sheetScale.current.y) * 10) / 10;
      if (dx || dy) moveRef.current(part, dx, dy);
    };
    doc.addEventListener('pointerup', drop);
    doc.addEventListener('pointercancel', drop);
  };

  return (
    <div ref={holder} className="w-full">
      <div className="relative mx-auto overflow-hidden rounded border bg-white shadow" style={{ width: WIDTH_MM * PX_PER_MM * scale, height: HEIGHT_MM * PX_PER_MM * scale }}>
        <iframe title={title} srcDoc={html} sandbox="allow-same-origin" onLoad={(event) => attach(event.currentTarget)}
          style={{ position: 'absolute', left: 0, top: 0, width: WIDTH_MM * PX_PER_MM, height: HEIGHT_MM * PX_PER_MM, border: 0, transform: `scale(${scale})`, transformOrigin: 'top left' }} />
      </div>
    </div>
  );
}
