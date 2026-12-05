import { useEffect, useEffectEvent, useState } from 'react';
import { Input } from '@/components/ui/input.tsx';
import type { CorgiSearchProps } from '@/modules/corgis/types.ts';

export function CorgiSearch({ value: urlValue, onSearch }: CorgiSearchProps) {
  const [text, setText] = useState(urlValue);
  const [seenUrlValue, setSeenUrlValue] = useState(urlValue);
  if (urlValue !== seenUrlValue) {
    setSeenUrlValue(urlValue);
    if (urlValue !== text.trim()) setText(urlValue);
  }

  const applyText = useEffectEvent(() => {
    const trimmed = text.trim();
    if (trimmed !== urlValue) onSearch(trimmed);
  });

  useEffect(() => {
    const timer = setTimeout(applyText, 300);
    return () => {
      clearTimeout(timer);
    };
  }, [text]);

  return (
    <Input
      type="search"
      aria-label="Search corgis"
      placeholder="Search by name or description"
      className="max-w-sm"
      value={text}
      onChange={(event) => {
        setText(event.target.value);
      }}
    />
  );
}
