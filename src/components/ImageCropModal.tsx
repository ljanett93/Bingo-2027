import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { Loader2, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import { exportCroppedProfileCanvas, validateProfileImageFile } from '../lib/utils';

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const CROP_RATIO = 0.88; // Circular aperture diameter relative to square stage

interface ImageCropModalProps {
  file: File | null;
  saving?: boolean;
  onCancel: () => void;
  onConfirm: (croppedDataUrl: string) => void | Promise<void>;
  onError: (message: string) => void;
}

interface CropTransform {
  zoom: number;
  offsetX: number;
  offsetY: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function ImageCropModal({
  file,
  saving = false,
  onCancel,
  onConfirm,
  onError,
}: ImageCropModalProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);

  const [stageSize, setStageSize] = useState(280);
  const [imageReady, setImageReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [transform, setTransform] = useState<CropTransform>({ zoom: 1, offsetX: 0, offsetY: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [exporting, setExporting] = useState(false);

  const transformRef = useRef<CropTransform>(transform);
  transformRef.current = transform;
  const stageSizeRef = useRef(stageSize);
  stageSizeRef.current = stageSize;

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragAnchorRef = useRef<{ x: number; y: number; offsetX: number; offsetY: number } | null>(
    null,
  );
  const pinchAnchorRef = useRef<{
    distance: number;
    midX: number;
    midY: number;
    zoom: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const getGeometry = useCallback((zoom: number, size: number) => {
    const img = imageRef.current;
    const cropDiameter = size * CROP_RATIO;
    if (!img) {
      return { cropDiameter, baseScale: 1, scale: zoom, imgW: 1, imgH: 1 };
    }
    const imgW = img.naturalWidth || img.width || 1;
    const imgH = img.naturalHeight || img.height || 1;
    const baseScale = cropDiameter / Math.min(imgW, imgH);
    return { cropDiameter, baseScale, scale: baseScale * zoom, imgW, imgH };
  }, []);

  const clampTransform = useCallback(
    (next: CropTransform, size = stageSizeRef.current): CropTransform => {
      const zoom = clamp(next.zoom, MIN_ZOOM, MAX_ZOOM);
      const { cropDiameter, scale, imgW, imgH } = getGeometry(zoom, size);
      const maxX = Math.max(0, (imgW * scale - cropDiameter) / 2);
      const maxY = Math.max(0, (imgH * scale - cropDiameter) / 2);
      return {
        zoom,
        offsetX: clamp(next.offsetX, -maxX, maxX),
        offsetY: clamp(next.offsetY, -maxY, maxY),
      };
    },
    [getGeometry],
  );

  // Load selected file
  useEffect(() => {
    if (!file) {
      imageRef.current = null;
      setImageReady(false);
      setLoadError(null);
      return;
    }

    const validationError = validateProfileImageFile(file);
    if (validationError) {
      onError(validationError);
      onCancel();
      return;
    }

    let cancelled = false;
    const objectUrl = URL.createObjectURL(file);
    setImageReady(false);
    setLoadError(null);
    setTransform({ zoom: 1, offsetX: 0, offsetY: 0 });
    pointersRef.current.clear();
    dragAnchorRef.current = null;
    pinchAnchorRef.current = null;

    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      if (!(img.naturalWidth || img.width) || !(img.naturalHeight || img.height)) {
        setLoadError('Could not read that image. Try another photo.');
        return;
      }
      imageRef.current = img;
      setTransform({ zoom: 1, offsetX: 0, offsetY: 0 });
      setImageReady(true);
    };
    img.onerror = () => {
      if (cancelled) return;
      setLoadError('Could not read that image. Try another photo.');
    };
    img.src = objectUrl;

    return () => {
      cancelled = true;
      URL.revokeObjectURL(objectUrl);
    };
  }, [file, onCancel, onError]);

  // Measure square stage container
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !file) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) {
        const nextSize = Math.round(rect.width);
        setStageSize((prev) => {
          if (prev !== nextSize && prev > 0) {
            const ratio = nextSize / prev;
            setTransform((curr) =>
              clampTransform(
                {
                  zoom: curr.zoom,
                  offsetX: curr.offsetX * ratio,
                  offsetY: curr.offsetY * ratio,
                },
                nextSize,
              ),
            );
          }
          return nextSize;
        });
      }
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [file, clampTransform]);

  // Close on Escape
  useEffect(() => {
    if (!file) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !exporting && !saving) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [file, exporting, saving, onCancel]);

  // Smooth mouse-wheel / trackpad zoom without scrolling background
  const applyZoom = useCallback(
    (nextZoomRaw: number) => {
      setTransform((curr) => {
        const nextZoom = clamp(nextZoomRaw, MIN_ZOOM, MAX_ZOOM);
        if (nextZoom === curr.zoom) return curr;
        const factor = nextZoom / curr.zoom;
        return clampTransform({
          zoom: nextZoom,
          offsetX: curr.offsetX * factor,
          offsetY: curr.offsetY * factor,
        });
      });
    },
    [clampTransform],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !file) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (!imageRef.current) return;
      const delta = -e.deltaY * 0.0022;
      applyZoom(transformRef.current.zoom * Math.exp(delta));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [file, applyZoom]);

  // Draw live WYSIWYG circular crop preview on canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    const img = imageRef.current;
    if (!canvas || !file) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelSize = Math.max(1, Math.round(stageSize * dpr));
    if (canvas.width !== pixelSize || canvas.height !== pixelSize) {
      canvas.width = pixelSize;
      canvas.height = pixelSize;
    }

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#0b1221';
    ctx.fillRect(0, 0, stageSize, stageSize);

    const cx = stageSize / 2;
    const cy = stageSize / 2;
    const cropDiameter = stageSize * CROP_RATIO;
    const cropRadius = cropDiameter / 2;

    if (img && imageReady) {
      const { scale, imgW, imgH } = getGeometry(transform.zoom, stageSize);
      const drawW = imgW * scale;
      const drawH = imgH * scale;
      const drawX = cx + transform.offsetX - drawW / 2;
      const drawY = cy + transform.offsetY - drawH / 2;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, drawX, drawY, drawW, drawH);
    }

    // Dimmed circular mask
    ctx.beginPath();
    ctx.rect(0, 0, stageSize, stageSize);
    ctx.arc(cx, cy, cropRadius, 0, Math.PI * 2, true);
    ctx.fillStyle = 'rgba(11, 18, 33, 0.72)';
    ctx.fill('evenodd');

    // Subtle thirds guide while actively dragging
    if (isDragging && imageReady) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, cropRadius, 0, Math.PI * 2);
      ctx.clip();
      ctx.strokeStyle = 'rgba(245, 216, 142, 0.28)';
      ctx.lineWidth = 1;
      const left = cx - cropRadius;
      const top = cy - cropRadius;
      for (const frac of [1 / 3, 2 / 3]) {
        const x = left + cropDiameter * frac;
        const y = top + cropDiameter * frac;
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.lineTo(x, top + cropDiameter);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(left, y);
        ctx.lineTo(left + cropDiameter, y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Champagne-gold circular border
    ctx.beginPath();
    ctx.arc(cx, cy, cropRadius, 0, Math.PI * 2);
    ctx.strokeStyle = '#e4bd62';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.restore();
  }, [file, stageSize, imageReady, transform, isDragging, getGeometry]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!imageReady || exporting || saving) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setIsDragging(true);

    const pts = Array.from(pointersRef.current.values());
    if (pts.length === 1) {
      dragAnchorRef.current = {
        x: pts[0].x,
        y: pts[0].y,
        offsetX: transformRef.current.offsetX,
        offsetY: transformRef.current.offsetY,
      };
      pinchAnchorRef.current = null;
    } else if (pts.length >= 2) {
      const [a, b] = pts;
      const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      pinchAnchorRef.current = {
        distance: dist,
        midX: (a.x + b.x) / 2,
        midY: (a.y + b.y) / 2,
        zoom: transformRef.current.zoom,
        offsetX: transformRef.current.offsetX,
        offsetY: transformRef.current.offsetY,
      };
      dragAnchorRef.current = null;
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const pts = Array.from(pointersRef.current.values());
    if (pts.length >= 2 && pinchAnchorRef.current) {
      const [a, b] = pts;
      const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const anchor = pinchAnchorRef.current;
      const nextZoom = clamp(anchor.zoom * (dist / anchor.distance), MIN_ZOOM, MAX_ZOOM);
      const factor = nextZoom / anchor.zoom;
      const rect = canvasRef.current?.getBoundingClientRect();
      const centerX = rect ? rect.left + rect.width / 2 : midX;
      const centerY = rect ? rect.top + rect.height / 2 : midY;
      const relMidX = anchor.midX - centerX;
      const relMidY = anchor.midY - centerY;
      const nextOffsetX = anchor.offsetX * factor + (midX - anchor.midX) + relMidX * (1 - factor);
      const nextOffsetY = anchor.offsetY * factor + (midY - anchor.midY) + relMidY * (1 - factor);
      setTransform(clampTransform({ zoom: nextZoom, offsetX: nextOffsetX, offsetY: nextOffsetY }));
    } else if (pts.length === 1 && dragAnchorRef.current) {
      const anchor = dragAnchorRef.current;
      const dx = pts[0].x - anchor.x;
      const dy = pts[0].y - anchor.y;
      setTransform(
        clampTransform({
          zoom: transformRef.current.zoom,
          offsetX: anchor.offsetX + dx,
          offsetY: anchor.offsetY + dy,
        }),
      );
    }
  };

  const handlePointerUpOrCancel = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const pts = Array.from(pointersRef.current.values());
    if (pts.length === 1) {
      dragAnchorRef.current = {
        x: pts[0].x,
        y: pts[0].y,
        offsetX: transformRef.current.offsetX,
        offsetY: transformRef.current.offsetY,
      };
      pinchAnchorRef.current = null;
    } else if (pts.length === 0) {
      dragAnchorRef.current = null;
      pinchAnchorRef.current = null;
      setIsDragging(false);
    }
  };

  const handleCanvasKeyDown = (e: ReactKeyboardEvent<HTMLCanvasElement>) => {
    if (!imageReady) return;
    const step = 10;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setTransform((c) => clampTransform({ ...c, offsetX: c.offsetX - step }));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setTransform((c) => clampTransform({ ...c, offsetX: c.offsetX + step }));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setTransform((c) => clampTransform({ ...c, offsetY: c.offsetY - step }));
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setTransform((c) => clampTransform({ ...c, offsetY: c.offsetY + step }));
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      applyZoom(transformRef.current.zoom + 0.15);
    } else if (e.key === '-') {
      e.preventDefault();
      applyZoom(transformRef.current.zoom - 0.15);
    }
  };

  const handleSave = async () => {
    const img = imageRef.current;
    if (!img || !imageReady) return;
    setExporting(true);
    setLoadError(null);
    try {
      const { cropDiameter, scale, imgW, imgH } = getGeometry(transform.zoom, stageSize);
      const sw = cropDiameter / scale;
      const sh = cropDiameter / scale;
      const sx = clamp(imgW / 2 - (cropDiameter / 2 + transform.offsetX) / scale, 0, Math.max(0, imgW - sw));
      const sy = clamp(imgH / 2 - (cropDiameter / 2 + transform.offsetY) / scale, 0, Math.max(0, imgH - sh));
      const dataUrl = exportCroppedProfileCanvas(img, { sx, sy, sw, sh }, 256);
      await onConfirm(dataUrl);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not crop that photo.');
    } finally {
      setExporting(false);
    }
  };

  if (!file || typeof document === 'undefined') return null;

  const isAdjusted =
    transform.zoom > 1.005 || Math.abs(transform.offsetX) > 1 || Math.abs(transform.offsetY) > 1;
  const busy = exporting || saving;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="crop-modal-title"
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden"
    >
      <button
        type="button"
        aria-label="Cancel cropping"
        disabled={busy}
        onClick={onCancel}
        className="absolute inset-0 bg-black/75 backdrop-blur-xs"
      />

      <div className="relative w-full sm:max-w-md max-h-[94dvh] bg-surface border border-line-strong rounded-t-3xl sm:rounded-2xl flex flex-col overflow-hidden animate-sheet-up">
        <div className="px-5 sm:px-6 pt-3 sm:pt-5 pb-4 border-b border-line shrink-0">
          <div
            aria-hidden="true"
            className="sm:hidden w-10 h-1 rounded-full bg-line-strong mx-auto mb-3"
          />
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 id="crop-modal-title" className="text-xl font-bold text-ink">
                Crop profile photo
              </h2>
              <p className="text-xs sm:text-sm text-ink-subtle mt-0.5">
                Drag to move and pinch or slide to zoom.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              aria-label="Close"
              className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center rounded-xl text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-5">
          <div
            ref={containerRef}
            className="w-[min(280px,calc(100vw-3rem))] h-[min(280px,calc(100vw-3rem))] sm:w-[320px] sm:h-[320px] mx-auto rounded-2xl overflow-hidden bg-canvas border border-line-strong relative"
          >
            <canvas
              ref={canvasRef}
              tabIndex={0}
              aria-label="Photo crop area. Drag with mouse or finger, or use arrow keys to reposition."
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUpOrCancel}
              onPointerCancel={handlePointerUpOrCancel}
              onKeyDown={handleCanvasKeyDown}
              className="w-full h-full block touch-none select-none cursor-grab active:cursor-grabbing focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold"
            />
            {!imageReady && !loadError && (
              <div className="absolute inset-0 flex items-center justify-center bg-canvas/85">
                <Loader2 className="w-6 h-6 text-gold animate-spin" aria-label="Loading photo" />
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <label htmlFor="crop-zoom-slider" className="font-medium text-ink-muted">
                Zoom <span className="font-mono font-tabular text-ink-subtle">{transform.zoom.toFixed(1)}×</span>
              </label>
              {isAdjusted && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setTransform({ zoom: 1, offsetX: 0, offsetY: 0 })}
                  className="text-gold-bright hover:underline inline-flex items-center gap-1 font-medium whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>Reset</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={!imageReady || busy || transform.zoom <= MIN_ZOOM}
                onClick={() => applyZoom(transform.zoom - 0.25)}
                aria-label="Zoom out"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-surface-muted border border-line-strong text-ink-muted hover:text-ink hover:border-gold/50 disabled:opacity-45 transition-colors shrink-0"
              >
                <ZoomOut className="w-4 h-4" aria-hidden="true" />
              </button>
              <input
                id="crop-zoom-slider"
                type="range"
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step={0.01}
                disabled={!imageReady || busy}
                value={transform.zoom}
                onChange={(e) => applyZoom(Number(e.target.value))}
                className="flex-1 h-2 accent-gold cursor-pointer"
              />
              <button
                type="button"
                disabled={!imageReady || busy || transform.zoom >= MAX_ZOOM}
                onClick={() => applyZoom(transform.zoom + 0.25)}
                aria-label="Zoom in"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-surface-muted border border-line-strong text-ink-muted hover:text-ink hover:border-gold/50 disabled:opacity-45 transition-colors shrink-0"
              >
                <ZoomIn className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {loadError && (
            <p
              role="alert"
              className="text-sm text-rose-accent bg-rose-bg border border-rose-line rounded-xl px-3.5 py-2.5"
            >
              {loadError}
            </p>
          )}
        </div>

        <div className="px-5 sm:px-6 py-4 border-t border-line bg-canvas/70 flex items-center gap-3 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-surface-muted border border-line-strong text-ink text-sm font-semibold hover:border-gold/50 disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!imageReady || busy || Boolean(loadError)}
            onClick={() => void handleSave()}
            className="flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-gold text-gold-ink text-sm font-semibold hover:bg-gold-hover disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            <span>{busy ? 'Saving...' : 'Save Photo'}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
