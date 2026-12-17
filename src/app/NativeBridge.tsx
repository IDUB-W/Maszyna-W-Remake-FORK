'use client';

import { useEffect, useState } from 'react';
import { ReportDialog } from '@/Components/Report/ReportDialog';

declare global {
  interface Window {
    __onNativeZoom?: (scale: number, normX: number, normY: number) => void;
    __onNativeShake?: () => void;
  }
}

export function NativeBridge() {

  const [reportOpen, setReportOpen] = useState(false);
  
  useEffect(() => {

    window.__onNativeShake = () => {
      setReportOpen(true);
    };
    
    const body = document.body;
    body.style.transformOrigin = '0 0';
    body.style.setProperty('transition', 'none', 'important');
    // No `will-change: transform` here: any transform (or will-change) on <body> makes it the
    // containing block for `position: fixed` elements, so the AI chat panel and dialogs would
    // stretch over the whole page height instead of the screen.

    let scale = 1;
    let tx = 0;
    let ty = 0;
    let dragging = false;
    let lastX = 0;
    let lastY = 0;

    const applyTransform = () => {
      // Without zoom leave <body> untransformed, so fixed panels stay pinned to the screen.
      const zoomed = scale > 1 || tx !== 0 || ty !== 0;
      body.style.transform = zoomed ? `translate3d(${tx}px, ${ty}px, 0) scale(${scale})` : '';
      body.style.willChange = zoomed ? 'transform' : '';
    };

    const clamp = () => {
      const w = body.offsetWidth || window.innerWidth;
      const h = body.offsetHeight || window.innerHeight;
      const minX = Math.min(0, window.innerWidth - w * scale);
      const minY = Math.min(0, window.innerHeight - h * scale);
      tx = Math.min(0, Math.max(minX, tx));
      ty = Math.min(0, Math.max(minY, ty));
    };

    window.__onNativeZoom = (nextScale, normX, normY) => {
      const rect = body.getBoundingClientRect();

      const fx = normX * window.innerWidth - (rect.left - tx);
      const fy = normY * window.innerHeight - (rect.top - ty);
      
      console.log(JSON.stringify({
        normX,
        normY,
        fx,
        fy,
        scrollY: window.scrollY,
        bodyTop: rect.top,
        ty,
        scale
      }));

      if (nextScale <= 1.01) {
        scale = 1;
        tx = 0;
        ty = 0;
      } else {
        tx = fx - (fx - tx) * (nextScale / scale);
        ty = fy - (fy - ty) * (nextScale / scale);
        scale = nextScale;
      }
      
      applyTransform();
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1 && scale > 1) {
        dragging = true;
        lastX = e.touches[0].clientX;
        lastY = e.touches[0].clientY;
      } else {
        dragging = false;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 1 || dragging) {
        if (e.cancelable) e.preventDefault();
      }

      if (!dragging || e.touches.length !== 1) return;

      tx += e.touches[0].clientX - lastX;
      ty += e.touches[0].clientY - lastY;

      lastX = e.touches[0].clientX;
      lastY = e.touches[0].clientY;

      clamp();
      applyTransform();
    };

    const onTouchEnd = () => {
      dragging = false;
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });

    return () => {
      delete window.__onNativeZoom;
      delete window.__onNativeShake;
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
    };
  }, []);

  return (
    <ReportDialog
      open={reportOpen}
      onClose={() => setReportOpen(false)}
    />
  );
}