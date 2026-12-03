import { useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { adDescriptionLimit, adTitleLimit } from '../../../shared/adLanguage.js';

export function useAdTranslation(fields: Record<string, string>, enabled: boolean) {
  const latest = useRef({ fields, enabled });
  const pending = useRef<symbol | null>(null);
  const [isTranslating, setIsTranslating] = useState<string | null>(null);
  latest.current = { fields, enabled };

  async function handleTranslate(text: string, targetLang: 'ar' | 'en', setter: Dispatch<SetStateAction<string>>, field: string) {
    if (!enabled || !text.trim() || pending.current) return;
    const token = Symbol(field);
    pending.current = token;
    setIsTranslating(field);
    try {
      const res = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, targetLang }),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (typeof data.translatedText !== 'string') return;
      const source = field.slice(0, -2) + (targetLang === 'ar' ? 'En' : 'Ar');
      const limit = field.toLowerCase().includes('desc') ? adDescriptionLimit : adTitleLimit;
      const translated = data.translatedText.slice(0, limit);
      setter(current => latest.current.enabled && latest.current.fields[source] === text
        && current === fields[field] ? translated : current);
    } catch (error) {
      console.warn('Ad translation failed:', error);
    } finally {
      pending.current = null;
      setIsTranslating(null);
    }
  }

  return { isTranslating, handleTranslate };
}
