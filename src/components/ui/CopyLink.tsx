import { useEffect, useState } from 'react';

/** Copies the address of the page, which BusLinks keeps pointing at the open route or stop. */
export function CopyLink() {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (state === 'idle') return;
    const timer = window.setTimeout(() => setState('idle'), 2000);
    return () => window.clearTimeout(timer);
  }, [state]);
  return (
    <button
      type="button"
      onClick={() => navigator.clipboard.writeText(window.location.href).then(() => setState('copied'), () => setState('failed'))}
      className="max-md:tap max-md:relative rounded-full bg-ink/[0.06] px-3 py-1 text-[12px] font-semibold hover:bg-ink/[0.12]"
      title="Copy a link to this"
    >
      {state === 'copied' ? 'Link copied' : state === 'failed' ? 'Couldn’t copy' : 'Copy link'}
    </button>
  );
}
