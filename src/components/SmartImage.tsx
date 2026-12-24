import React, { useEffect, useRef, useState } from 'react';

type QueueEntry = {
  id: number;
  start: () => void;
};

const MAX_CONCURRENT = 2;
const MIN_GAP_MS = 120;

let activeCount = 0;
let lastStartTime = 0;
let nextEntryId = 1;
const pendingQueue: QueueEntry[] = [];
const loadedSrcCache = new Set<string>();
let pumpTimer: ReturnType<typeof setTimeout> | null = null;

function pumpQueue() {
  if (pumpTimer) {
    clearTimeout(pumpTimer);
    pumpTimer = null;
  }
  while (activeCount < MAX_CONCURRENT && pendingQueue.length > 0) {
    const now = Date.now();
    const wait = MIN_GAP_MS - (now - lastStartTime);
    if (wait > 0) {
      pumpTimer = setTimeout(pumpQueue, wait);
      return;
    }
    const next = pendingQueue.shift();
    if (!next) return;
    activeCount++;
    lastStartTime = Date.now();
    next.start();
  }
}

function enqueueImageLoad(start: () => void): () => void {
  const id = nextEntryId++;
  pendingQueue.push({ id, start });
  pumpQueue();
  return () => {
    const idx = pendingQueue.findIndex((item) => item.id === id);
    if (idx !== -1) {
      pendingQueue.splice(idx, 1);
    }
  };
}

function releaseImageSlot() {
  activeCount = Math.max(0, activeCount - 1);
  pumpQueue();
}

export interface SmartImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'loading'> {
  src: string;
  alt: string;
  rootMargin?: string;
}

/**
 * Viewport-gated + concurrency-throttled image component.
 * Prevents Chromium's wide native lazy-load lookahead from firing 20+ simultaneous
 * image requests on initial page load (which can trip reverse-proxy rate limits).
 */
export const SmartImage: React.FC<SmartImageProps> = ({
  src,
  alt,
  className = '',
  rootMargin = '120px',
  onLoad,
  onError,
  ...rest
}) => {
  const containerRef = useRef<HTMLImageElement | null>(null);
  const alreadyCached = Boolean(src && loadedSrcCache.has(src));
  const [inView, setInView] = useState(alreadyCached);
  const [activeSrc, setActiveSrc] = useState<string | undefined>(alreadyCached ? src : undefined);
  const [loaded, setLoaded] = useState(alreadyCached);
  const slotHeldRef = useRef(false);

  useEffect(() => {
    if (!src) return;
    if (loadedSrcCache.has(src)) {
      setInView(true);
      setActiveSrc(src);
      setLoaded(true);
      return;
    }
    setActiveSrc(undefined);
    setLoaded(false);
    setInView(false);
  }, [src]);

  useEffect(() => {
    if (inView || !src) return;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [inView, rootMargin, src]);

  useEffect(() => {
    if (!inView || !src || activeSrc === src) return;
    if (loadedSrcCache.has(src)) {
      setActiveSrc(src);
      setLoaded(true);
      return;
    }

    let cancelled = false;
    const cancelPending = enqueueImageLoad(() => {
      if (cancelled) {
        releaseImageSlot();
        return;
      }
      slotHeldRef.current = true;
      setActiveSrc(src);
    });

    return () => {
      cancelled = true;
      cancelPending();
      if (slotHeldRef.current) {
        slotHeldRef.current = false;
        releaseImageSlot();
      }
    };
  }, [inView, src, activeSrc]);

  const handleLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    if (src) loadedSrcCache.add(src);
    setLoaded(true);
    if (slotHeldRef.current) {
      slotHeldRef.current = false;
      releaseImageSlot();
    }
    onLoad?.(e);
  };

  const handleError = (e: React.SyntheticEvent<HTMLImageElement>) => {
    if (slotHeldRef.current) {
      slotHeldRef.current = false;
      releaseImageSlot();
    }
    onError?.(e);
  };

  return (
    <img
      ref={containerRef}
      src={activeSrc}
      alt={alt}
      decoding="async"
      onLoad={handleLoad}
      onError={handleError}
      className={`${className} transition-opacity duration-300 ${loaded ? 'opacity-100' : 'opacity-0'}`}
      {...rest}
    />
  );
};
