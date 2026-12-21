'use client';

import { useEffect, useState } from 'react';
import { drawingInput, DRAWING_HEIGHT, DRAWING_WIDTH } from '@/lib/ogiri/drawing-data';
import type { DrawingData } from '@/lib/ogiri/types';
import styles from './DrawingGamePanel.module.css';

const cache = new Map<string, Promise<DrawingData>>();
export function loadDrawing(code: string, id: string) {
  const key = `${code}/${id}`;
  let promise = cache.get(key);
  if (!promise) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    promise = fetch(`/api/ogiri/${code}/drawings/${encodeURIComponent(id)}`, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('絵を読み込めませんでした。');
        return drawingInput(await response.json());
      }).catch(error => { cache.delete(key); throw error; }).finally(() => clearTimeout(timeout));
    cache.set(key, promise);
    if (cache.size > 128) cache.delete(cache.keys().next().value!);
  }
  return promise;
}
export function DrawingPicture({ data, label = '伝言の絵' }: { data: DrawingData; label?: string }) {
  return <svg className={styles.picture} viewBox={`0 0 ${DRAWING_WIDTH} ${DRAWING_HEIGHT}`} role="img" aria-label={label}>
    <rect width={DRAWING_WIDTH} height={DRAWING_HEIGHT} fill="#ffffff" />
    {data.strokes.map((stroke, i) => stroke.p.length === 2
      ? <circle key={i} cx={stroke.p[0]} cy={stroke.p[1]} r={stroke.w / 2} fill={stroke.c} />
      : <polyline key={i} points={stroke.p.map((n, index) => `${n}${index % 2 ? ' ' : ','}`).join('')}
        fill="none" stroke={stroke.c} strokeWidth={stroke.w} strokeLinecap="round" strokeLinejoin="round" />)}
  </svg>;
}
function DrawingAsset({ code, id, label }: { code: string; id: string; label?: string }) {
  const [data, setData] = useState<DrawingData | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    // Nobody can press a retry button on the TV, and one slow fetch must not cost the punchline.
    loadDrawing(code, id).then(value => { if (active) setData(value); })
      .catch(() => { if (active) retry = setTimeout(() => setAttempt(attempt + 1), Math.min(15000, 1000 * 2 ** attempt)); });
    return () => { active = false; clearTimeout(retry); };
  }, [code, id, attempt]);
  // The placeholder takes the picture's own box (4:3, and each screen's height limit), so nothing below it moves when
  // the picture arrives: on a phone the answer choices sit under the quiz picture, and a shift there turns a tap into
  // a different guess.
  return data ? <DrawingPicture data={data} label={label} />
    : <div className={`${styles.picture} ${styles.picturePlaceholder}`}>絵を読み込み中…</div>;
}
export function DrawingImage(props: { code: string; id: string; label?: string }) {
  return <DrawingAsset key={`${props.code}/${props.id}`} {...props} />;
}
