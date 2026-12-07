import { useEffect, useRef } from 'react';

interface AcousticCoreProps {
  mode: 'idle' | 'listening' | 'processing' | 'speaking';
  size?: number;
}

export function AcousticCore({ mode, size = 168 }: AcousticCoreProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let phase = 0;

    const drawFrame = () => {
      ctx.clearRect(0, 0, size, size);
      const cx = size / 2;
      const cy = size / 2;

      const speed =
        mode === 'listening'
          ? 0.055
          : mode === 'processing'
            ? 0.044
            : mode === 'speaking'
              ? 0.05
              : 0.011;
      if (!prefersReduced) {
        phase += speed;
      }

      const ringColor =
        mode === 'listening'
          ? '220, 76, 62'
          : mode === 'speaking'
            ? '201, 164, 97'
            : mode === 'processing'
              ? '148, 163, 184'
              : '201, 164, 97';

      // Precision outer calibration ticks
      const tickOuterR = size * 0.465;
      const tickInnerR = size * 0.44;
      const tickCount = 36;
      for (let i = 0; i < tickCount; i++) {
        const angle = (i / tickCount) * Math.PI * 2 + phase * 0.12;
        const isMajor = i % 3 === 0;
        const r1 = isMajor ? tickInnerR - 2 : tickInnerR + 1;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
        ctx.lineTo(cx + Math.cos(angle) * tickOuterR, cy + Math.sin(angle) * tickOuterR);
        ctx.strokeStyle = `rgba(${ringColor}, ${isMajor ? 0.36 : 0.14})`;
        ctx.lineWidth = isMajor ? 1.25 : 0.75;
        ctx.stroke();
      }

      // Rotating segmented orbital arcs
      const arcSegments = [
        { r: size * 0.405, span: Math.PI * 0.55, dir: 1, opacity: 0.35, width: 1.5 },
        { r: size * 0.405, span: Math.PI * 0.42, dir: 1, offset: Math.PI, opacity: 0.22, width: 1.5 },
        { r: size * 0.355, span: Math.PI * 0.65, dir: -1.35, offset: 0.7, opacity: 0.28, width: 1 },
      ];
      arcSegments.forEach((arc) => {
        const start = phase * arc.dir * 0.5 + (arc.offset || 0);
        ctx.beginPath();
        ctx.arc(cx, cy, arc.r, start, start + arc.span);
        ctx.strokeStyle = `rgba(${ringColor}, ${arc.opacity})`;
        ctx.lineWidth = arc.width;
        ctx.stroke();
      });

      // Harmonic acoustic waveform rings
      const rings = [
        { baseR: size * 0.3, amp: mode === 'idle' ? 0.6 : 2.8, opacity: 0.36, width: 1.25 },
        { baseR: size * 0.225, amp: mode === 'idle' ? 0.8 : 3.2, opacity: 0.62, width: 1.5 },
        { baseR: size * 0.145, amp: mode === 'idle' ? 0.5 : 2.1, opacity: 0.88, width: 1.8 },
      ];

      rings.forEach((ring, idx) => {
        ctx.beginPath();
        const segments = 72;
        for (let i = 0; i <= segments; i++) {
          const theta = (i / segments) * Math.PI * 2;
          const harmonic =
            Math.sin(theta * (idx + 2) + phase * (idx % 2 === 0 ? 1 : -1.2)) * ring.amp;
          const r = ring.baseR + harmonic;
          const x = cx + Math.cos(theta) * r;
          const y = cy + Math.sin(theta) * r;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.strokeStyle = `rgba(${ringColor}, ${ring.opacity})`;
        ctx.lineWidth = ring.width;
        ctx.stroke();
      });

      // Soft radial core halo + inner nucleus
      const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 0.18);
      halo.addColorStop(0, `rgba(${ringColor}, 0.28)`);
      halo.addColorStop(1, `rgba(${ringColor}, 0)`);
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.18, 0, Math.PI * 2);
      ctx.fillStyle = halo;
      ctx.fill();

      const coreRadius =
        size * 0.055 + (mode === 'speaking' ? Math.sin(phase * 2.2) * 1.6 : mode === 'listening' ? Math.sin(phase * 2) * 1.1 : 0);
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(2, coreRadius), 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${ringColor}, 0.92)`;
      ctx.fill();

      if (!prefersReduced) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    drawFrame();
    return () => cancelAnimationFrame(rafId);
  }, [mode, size]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: size, height: size }}
      className="block shrink-0"
      aria-label={`Betty acoustic core state: ${mode}`}
    />
  );
}
