import { useState, type ImgHTMLAttributes, type ReactNode } from 'react';

/** An image that shows `fallback` if it can't be loaded, in place of the browser's broken-picture mark. */
export function Photo({ fallback, ...img }: ImgHTMLAttributes<HTMLImageElement> & { fallback: ReactNode }) {
  const [failed, setFailed] = useState(false);
  return failed ? fallback : <img {...img} onError={() => setFailed(true)} />;
}
