import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Compass,
  LocateFixed,
  MapPin,
  Navigation,
  RefreshCw,
} from 'lucide-react';
import {
  computeCompassRotation,
  computeDistanceToKaabaKm,
  computeQiblaBearing,
  formatCompassDirectionID,
} from '../../lib/qiblaMath';
import { Badge, Button, Card } from '../../components/UI';

export function QiblaSection({ prefs, onOpenLocationSheet }) {
  const lat = Number.isFinite(Number(prefs?.latitude)) ? Number(prefs.latitude) : -6.2088;
  const lon = Number.isFinite(Number(prefs?.longitude)) ? Number(prefs.longitude) : 106.8456;

  const qiblaBearing = useMemo(() => computeQiblaBearing(lat, lon), [lat, lon]);
  const distanceKm = useMemo(() => computeDistanceToKaabaKm(lat, lon), [lat, lon]);
  const directionLabel = useMemo(() => formatCompassDirectionID(qiblaBearing), [qiblaBearing]);

  const [sensorActive, setSensorActive] = useState(false);
  const [sensorError, setSensorError] = useState('');
  const [deviceHeading, setDeviceHeading] = useState(null);

  const handleOrientation = useCallback((event) => {
    let heading = null;
    if (typeof event.webkitCompassHeading === 'number' && Number.isFinite(event.webkitCompassHeading)) {
      heading = event.webkitCompassHeading;
    } else if (typeof event.alpha === 'number' && Number.isFinite(event.alpha)) {
      heading = (360 - event.alpha) % 360;
    }
    if (heading !== null) {
      setDeviceHeading(heading);
    }
  }, []);

  useEffect(() => {
    if (!sensorActive) return undefined;
    const eventName = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
    window.addEventListener(eventName, handleOrientation, true);
    if (eventName !== 'deviceorientation') {
      window.addEventListener('deviceorientation', handleOrientation, true);
    }
    const timeoutId = setTimeout(() => {
      setSensorError((prev) =>
        prev || ''
      );
    }, 2500);
    return () => {
      clearTimeout(timeoutId);
      window.removeEventListener(eventName, handleOrientation, true);
      window.removeEventListener('deviceorientation', handleOrientation, true);
    };
  }, [sensorActive, handleOrientation]);

  const enableCompass = async () => {
    setSensorError('');
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      setSensorError('Perangkat ini tidak menyediakan sensor kompas (magnetometer). Gunakan arah derajat statis relatif ke Utara.');
      return;
    }
    try {
      if (typeof window.DeviceOrientationEvent.requestPermission === 'function') {
        const perm = await window.DeviceOrientationEvent.requestPermission();
        if (perm !== 'granted') {
          setSensorError('Izin sensor kompas ditolak. Silakan izinkan akses gerak & orientasi di pengaturan browser.');
          return;
        }
      }
      setSensorActive(true);
    } catch {
      setSensorError('Gagal mengaktifkan sensor kompas. Pastikan membuka lewat HTTPS di HP.');
    }
  };

  const stopCompass = () => {
    setSensorActive(false);
    setDeviceHeading(null);
  };

  const rotation = useMemo(
    () => computeCompassRotation(qiblaBearing, sensorActive ? deviceHeading : null),
    [deviceHeading, qiblaBearing, sensorActive]
  );

  const ticks = useMemo(() => Array.from({ length: 36 }, (_, i) => i * 10), []);

  return (
    <div className="space-y-3">
      {/* Info Header */}
      <Card className="p-4 bg-gradient-to-br from-teal-deep via-[#145d6f] to-[#0b3945] text-white border-0 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[10px] font-semibold text-white/75 flex items-center gap-1">
              <MapPin className="w-3 h-3 text-coral-soft" /> {prefs?.cityName || 'KOTA JAKARTA'}
            </p>
            <h2 className="text-xl font-extrabold tracking-tight tabular-nums mt-0.5">
              {qiblaBearing.toFixed(1)}° <span className="text-sm font-bold text-coral-soft">{directionLabel}</span>
            </h2>
          </div>
          <button
            type="button"
            onClick={onOpenLocationSheet}
            className="min-h-[34px] px-2.5 rounded-xl bg-white/15 border border-white/25 text-[11px] font-bold flex items-center gap-1 shrink-0"
          >
            <LocateFixed className="w-3.5 h-3.5" /> Lokasi
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <div className="rounded-xl bg-black/20 border border-white/15 px-3 py-2">
            <p className="text-[10px] text-white/70">Jarak ke Ka&apos;bah</p>
            <p className="font-extrabold tabular-nums">{distanceKm.toLocaleString('id-ID')} km</p>
          </div>
          <div className="rounded-xl bg-black/20 border border-white/15 px-3 py-2">
            <p className="text-[10px] text-white/70">Koordinat</p>
            <p className="font-bold tabular-nums truncate">
              {lat.toFixed(3)}, {lon.toFixed(3)}
            </p>
          </div>
        </div>
      </Card>

      {/* Alignment Status */}
      <Card
        className={`p-3 text-center text-xs font-bold transition-colors ${
          rotation.hasSensor && rotation.isAligned
            ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
            : 'bg-white dark:bg-dark-card'
        }`}
      >
        {rotation.hasSensor ? (
          rotation.isAligned ? (
            <span className="flex items-center justify-center gap-1.5">
              <Navigation className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              Sejajar Arah Kiblat! (deviasi ±{rotation.absDelta.toFixed(1)}°)
            </span>
          ) : (
            <span>
              Putar perangkat{' '}
              <strong className="text-coral tabular-nums">{rotation.absDelta.toFixed(0)}°</strong>{' '}
              {rotation.delta > 0 ? 'ke kanan (searah jarum jam)' : 'ke kiri (berlawanan jarum jam)'}
            </span>
          )
        ) : sensorActive ? (
          <span className="text-slate-600 dark:text-slate-300 flex items-center justify-center gap-1.5">
            <RefreshCw className="w-3.5 h-3.5 animate-spin" /> Menunggu bacaan sensor kompas perangkat...
          </span>
        ) : (
          <span className="text-slate-600 dark:text-slate-300">
            Tampilan statis: <strong>Utara (U) di atas</strong>. Kiblat berada di <strong>{qiblaBearing.toFixed(1)}° ({directionLabel})</strong>.
          </span>
        )}
      </Card>

      {/* SVG Compass Dial */}
      <Card className="p-5 flex flex-col items-center justify-center gap-4">
        <div className="relative w-64 h-64 select-none">
          {/* Top reference phone pointer */}
          <div className="absolute -top-2 left-1/2 -translate-x-1/2 z-10 w-0 h-0 border-l-[8px] border-r-[8px] border-b-[12px] border-l-transparent border-r-transparent border-b-coral" />

          <svg viewBox="0 0 240 240" className="w-full h-full">
            {/* Outer ring */}
            <circle
              cx="120"
              cy="120"
              r="112"
              className="fill-cream/70 dark:fill-dark-bg stroke-slate-200 dark:stroke-dark-border"
              strokeWidth="4"
            />

            {/* Rotating Dial (North-aligned or live sensor-rotated) */}
            <g
              style={{
                transform: `rotate(${rotation.dialRotation}deg)`,
                transformOrigin: '120px 120px',
                transition: 'transform 120ms ease-out',
              }}
            >
              {ticks.map((deg) => {
                const isMajor = deg % 90 === 0;
                const isMid = deg % 30 === 0;
                const y1 = isMajor ? 14 : isMid ? 16 : 19;
                return (
                  <line
                    key={deg}
                    x1="120"
                    y1={y1}
                    x2="120"
                    y2="25"
                    className={isMajor ? 'stroke-teal-deep dark:stroke-teal-300' : 'stroke-slate-300 dark:stroke-slate-600'}
                    strokeWidth={isMajor ? 2.5 : 1.2}
                    transform={`rotate(${deg} 120 120)`}
                  />
                );
              })}

              <text x="120" y="42" textAnchor="middle" className="fill-coral text-[13px] font-extrabold">
                U
              </text>
              <text x="198" y="125" textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[12px] font-bold">
                T
              </text>
              <text x="120" y="207" textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[12px] font-bold">
                S
              </text>
              <text x="42" y="125" textAnchor="middle" className="fill-slate-500 dark:fill-slate-400 text-[12px] font-bold">
                B
              </text>
            </g>

            {/* Qibla Needle + Ka'bah Marker */}
            <g
              style={{
                transform: `rotate(${rotation.needleRotation}deg)`,
                transformOrigin: '120px 120px',
                transition: 'transform 120ms ease-out',
              }}
            >
              <polygon
                points="120,24 111,120 129,120"
                className={rotation.hasSensor && rotation.isAligned ? 'fill-emerald-600' : 'fill-teal-deep'}
              />
              <polygon points="120,210 113,120 127,120" className="fill-slate-300/80 dark:fill-slate-600/80" />
              {/* Ka'bah miniature cube icon at arrow tip */}
              <rect x="112" y="14" width="16" height="16" rx="3" fill="#1e293b" stroke="#f59e0b" strokeWidth="1.5" />
              <line x1="112" y1="20" x2="128" y2="20" stroke="#f59e0b" strokeWidth="1.8" />
            </g>

            {/* Center pin */}
            <circle cx="120" cy="120" r="10" className="fill-white dark:fill-dark-card stroke-teal-deep" strokeWidth="3" />
            <circle cx="120" cy="120" r="3.5" className="fill-coral" />
          </svg>
        </div>

        <div className="w-full space-y-2">
          {!sensorActive ? (
            <Button onClick={enableCompass} className="w-full min-h-[44px] text-xs">
              <Compass className="w-4 h-4" /> Aktifkan Kompas Sensor
            </Button>
          ) : (
            <Button variant="soft" onClick={stopCompass} className="w-full min-h-[44px] text-xs">
              Matikan Sensor Kompas
            </Button>
          )}
          {sensorError && (
            <p className="text-[11px] text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl p-2.5 leading-snug">
              {sensorError}
            </p>
          )}
          {rotation.hasSensor && (
            <div className="flex justify-center">
              <Badge tone="teal">Heading HP: {deviceHeading.toFixed(0)}°</Badge>
            </div>
          )}
        </div>
      </Card>

      {/* Calibration Tips */}
      <Card className="p-3.5 text-[11px] text-slate-600 dark:text-slate-300 space-y-1 bg-cream/80 dark:bg-dark-card/60 border-dashed">
        <p className="font-extrabold text-teal-deep dark:text-teal-200">Tips Kalibrasi Akurat</p>
        <p>• Letakkan ponsel mendatar, jauh dari logam, magnet casing, atau speaker.</p>
        <p>• Jika arah terasa melenceng, gerakkan ponsel membentuk angka <strong>8</strong> beberapa kali.</p>
        <p>• Arah dihitung dengan trigonometri bola (great-circle bearing) menuju Ka&apos;bah (21.4225° LU, 39.8262° BT).</p>
      </Card>
    </div>
  );
}
