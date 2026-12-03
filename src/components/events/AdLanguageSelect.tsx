import { adContentLanguages } from '../../../shared/adLanguage.js';
import type { AdContentLanguage, Language } from '../../types';

export function AdLanguageSelect({ lang, value, onChange, required = true }: {
  lang: Language;
  required?: boolean;
  value: AdContentLanguage | null;
  onChange: (value: AdContentLanguage | null) => void;
}) {
  const labels = lang === 'ar' ? ['العربية فقط', 'الإنجليزية فقط', 'العربية والإنجليزية']
    : ['Arabic only', 'English only', 'Arabic and English'];
  return (
    <label className="block space-y-1 text-sm font-semibold">
      <span>{lang === 'ar' ? 'لغة الإعلان' : 'Ad language'}</span>
      <select required={required} value={value ?? ''} onChange={event => onChange((event.target.value || null) as AdContentLanguage | null)}
        className="block w-full rounded-xl border border-current/20 bg-white/10 px-3 py-2 [&>option]:text-black">
        <option value="" disabled>{lang === 'ar' ? 'اختر لغة الإعلان' : 'Choose the ad language'}</option>
        {adContentLanguages.map((mode, index) => <option key={mode} value={mode}>{labels[index]}</option>)}
      </select>
    </label>
  );
}
