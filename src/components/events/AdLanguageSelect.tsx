import { adContentLanguages } from '../../../shared/adLanguage.js';
import type { AdContentLanguage, Language } from '../../types';

export function adAppearancePrompt(lang: Language) {
  return lang === 'ar' ? 'اختر قسم ظهور الإعلان بحسب اللغة' : 'Choose where your ad appears by language';
}

export function adAppearanceOption(lang: Language, mode: AdContentLanguage) {
  const labels = lang === 'ar'
    ? { ar: 'عربي فقط', en: 'English only', both: 'كلا القسمين' }
    : { ar: 'Arabic only', en: 'English only', both: 'Both sections' };
  return labels[mode];
}

export function AdLanguageSelect({ lang, value, onChange, required = true }: {
  lang: Language;
  required?: boolean;
  value: AdContentLanguage | null;
  onChange: (value: AdContentLanguage | null) => void;
}) {
  return (
    <label className="block space-y-1 text-sm font-semibold">
      <span>{adAppearancePrompt(lang)}</span>
      <select required={required} value={value ?? ''} onChange={event => onChange((event.target.value || null) as AdContentLanguage | null)}
        className="block w-full rounded-xl border border-current/20 bg-white/10 px-3 py-2 [&>option]:text-black">
        <option value="" disabled>{adAppearancePrompt(lang)}</option>
        {adContentLanguages.map(mode => <option key={mode} value={mode}>{adAppearanceOption(lang, mode)}</option>)}
      </select>
    </label>
  );
}
