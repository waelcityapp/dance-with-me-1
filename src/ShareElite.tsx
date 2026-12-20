import { useState } from 'react';
import { Share2 } from 'lucide-react';

export default function ShareElite({en}:{en:boolean}) {
  const [result, setResult] = useState('');
  const url = new URL(en ? '/elite?lang=en' : '/elite', location.origin).href;
  async function share() {
    setResult('');
    if (navigator.share) {
      try { await navigator.share({title:'CityEve Elite',url}); return; }
      catch (error) { if (error instanceof Error && error.name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); setResult(en ? 'Link copied' : 'تم نسخ الرابط'); }
    catch { setResult(url); }
  }
  return <div className="max-w-full">
    <button onClick={share} className="inline-flex items-center gap-2 rounded-full border border-[#efca81]/70 px-4 py-2 text-sm text-white hover:bg-white/10">
      <Share2 size={16}/>{en ? 'Share CityEve Elite' : 'مشاركة CityEve Elite'}
    </button>
    <div role="status" className="select-all break-all text-sm">{result}</div>
  </div>;
}
