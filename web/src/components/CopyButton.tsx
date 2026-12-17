import { useEffect, useRef, useState } from 'react';

export function CopyButton({
  text,
  label = '복사',
  ariaLabel,
  className = 'btn small',
  disabled = false,
}: {
  text: string;
  label?: string;
  ariaLabel?: string;
  className?: string;
  disabled?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      prompt('복사할 내용', text);
    }
  };
  return (
    <button type="button" className={className} onClick={copy} aria-label={ariaLabel ?? label} disabled={disabled}>
      {copied ? '복사됨' : label}
    </button>
  );
}
