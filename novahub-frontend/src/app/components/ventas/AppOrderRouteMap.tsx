import { useEffect, useRef, useState } from 'react';
import { api } from '../../services/api';
import { GoogleMap } from '../ui/GoogleMap';

const KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;
type Point = { lat: number; lng: number; capturedAt: string };

let loading: Promise<any> | null = null;
function loadMaps(): Promise<any> {
  const win = window as any;
  if (win.google?.maps?.Map) return Promise.resolve(win.google.maps);
  if (!KEY) return Promise.reject(new Error('sin llave'));
  loading ??= new Promise((resolve, reject) => {
    win.__nhAppRouteMaps = () => resolve(win.google.maps);
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${KEY}&callback=__nhAppRouteMaps`;
    script.async = true;
    script.onerror = () => { loading = null; reject(new Error('No cargó el mapa')); };
    document.head.appendChild(script);
  });
  return loading;
}

/** Recorrido del conductor. Después de la primera carga solo pide los puntos nuevos. */
export function AppOrderRouteMap({ orderId, label }: { orderId: string; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [points, setPoints] = useState<Point[]>([]);
  const [failed, setFailed] = useState(false);
  const line = useRef<any>(null);
  const marker = useRef<any>(null);
  const map = useRef<any>(null);

  useEffect(() => {
    let since = '';
    let active = true;
    const load = () => api.get<{ points: Point[] }>(`/app-orders/${orderId}/route${since ? `?since=${encodeURIComponent(since)}` : ''}`)
      .then((result) => {
        if (!active || !result.points.length) return;
        since = result.points[result.points.length - 1].capturedAt;
        setPoints((current) => [...current, ...result.points]);
      })
      .catch(() => undefined);
    setPoints([]);
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 15_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [orderId]);

  useEffect(() => {
    if (!points.length) return;
    let active = true;
    loadMaps().then((maps) => {
      if (!active || !box.current) return;
      const path = points.map(({ lat, lng }) => ({ lat, lng }));
      const last = path[path.length - 1];
      if (!map.current) {
        map.current = new maps.Map(box.current, { center: last, zoom: 13, streetViewControl: false, mapTypeControl: false });
        line.current = new maps.Polyline({ map: map.current, strokeColor: '#0891b2', strokeWeight: 4 });
        marker.current = new maps.Marker({ map: map.current });
        const bounds = new maps.LatLngBounds();
        path.forEach((point) => bounds.extend(point));
        if (path.length > 1) map.current.fitBounds(bounds);
      }
      line.current.setPath(path);
      marker.current.setPosition(last);
    }).catch(() => setFailed(true));
    return () => { active = false; };
  }, [points]);

  const last = points[points.length - 1];
  if (!last) return <GoogleMap query="" label="El conductor aún no comparte ubicación" />;
  if (failed || !KEY) return <GoogleMap query={`${last.lat},${last.lng}`} label={label} />;
  return <div ref={box} aria-label={label} className="h-[220px] w-full overflow-hidden rounded-2xl border border-border/60" />;
}
