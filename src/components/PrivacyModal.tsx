import React from 'react';
import {
  X,
  ShieldCheck,
  Lock,
  Database,
  Fingerprint,
  Globe,
  Users,
  Trash2,
  Mail,
  ExternalLink,
  AlertTriangle,
  FileText,
  CheckCircle2,
} from 'lucide-react';
import { FortuneLogo, LogoStyle } from './FortuneLogo';
import { ACCOUNT_DELETION_POLICY } from '../data/accountDeletionPolicy';
import { PRIVACY_POLICY, PrivacyPolicySection } from '../data/privacyPolicy';
import type { Lang } from '../utils/i18n';
import { pick } from '../utils/i18nText';

interface PrivacyModalProps {
  isOpen: boolean;
  onClose: () => void;
  lang: Lang;
  logoStyle?: LogoStyle;
}

const SECTION_ICON_MAP: Record<PrivacyPolicySection['icon'], React.ReactNode> = {
  shield: <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />,
  database: <Database className="w-4 h-4 text-sky-600 shrink-0" />,
  fingerprint: <Fingerprint className="w-4 h-4 text-violet-600 shrink-0" />,
  lock: <Lock className="w-4 h-4 text-emerald-600 shrink-0" />,
  globe: <Globe className="w-4 h-4 text-amber-600 shrink-0" />,
  users: <Users className="w-4 h-4 text-indigo-600 shrink-0" />,
  trash: <Trash2 className="w-4 h-4 text-rose-600 shrink-0" />,
  mail: <Mail className="w-4 h-4 text-emerald-600 shrink-0" />,
};

export const PrivacyModal: React.FC<PrivacyModalProps> = ({
  isOpen,
  onClose,
  lang,
  logoStyle = 'pixiu',
}) => {
  if (!isOpen) return null;

  const localePolicy = PRIVACY_POLICY[lang];
  const deletionPolicy = ACCOUNT_DELETION_POLICY[lang];

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-modal-title"
    >
      <div className="bg-white rounded-3xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden animate-in zoom-in-95 duration-200">
        {/* Modal Header */}
        <div className="p-5 sm:p-6 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 bg-emerald-500/20 rounded-xl border border-emerald-500/30 shrink-0">
              <FortuneLogo style={logoStyle} className="w-7 h-7" />
            </div>
            <div className="min-w-0">
              <h2 id="privacy-modal-title" className="text-lg sm:text-xl font-bold flex items-center gap-2 truncate">
                <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
                <span className="truncate">{localePolicy.title}</span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5 truncate">
                {localePolicy.subtitle} · {localePolicy.lastUpdatedLabel}: {PRIVACY_POLICY.lastUpdated}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={pick('ပိတ်ရန်', 'Close', lang)}
            className="p-2 hover:bg-slate-800 rounded-xl text-slate-400 hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Highlights Strip */}
        <div className="px-5 py-3 bg-emerald-50/80 border-b border-emerald-100 grid grid-cols-1 sm:grid-cols-2 gap-1.5 shrink-0">
          {localePolicy.highlights.map((item) => (
            <div key={item} className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-900">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>{item}</span>
            </div>
          ))}
        </div>

        {/* Scrollable Content */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-4 text-slate-700 leading-relaxed text-sm">
          {localePolicy.sections.map((section) => (
            <section
              key={section.id}
              className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2"
            >
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                {SECTION_ICON_MAP[section.icon]}
                <span>{section.title}</span>
              </h3>
              <p className="text-xs text-slate-600">{section.summary}</p>
              <ul className="space-y-1.5 text-xs text-slate-700 list-disc pl-5">
                {section.items.map((bullet) => (
                  <li key={bullet}>{bullet}</li>
                ))}
              </ul>
            </section>
          ))}

          {/* Account Deletion Policy (Grace Period & Retention Rules) */}
          <div
            id="account-deletion-policy"
            className="p-4 rounded-2xl bg-rose-50/70 border border-rose-200 space-y-2.5"
          >
            <h3 className="text-sm font-bold text-rose-900 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{deletionPolicy.title}</span>
            </h3>
            <p className="text-xs text-rose-800">{deletionPolicy.subtitle}</p>
            <div className="space-y-2 text-xs text-slate-700">
              {deletionPolicy.sections.map((sec) => (
                <div key={sec.heading} className="bg-white/80 rounded-xl p-3 border border-rose-100">
                  <p className="font-bold text-slate-900 mb-1 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                    <span>{sec.heading}</span>
                  </p>
                  <p className="text-slate-600">{sec.body}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Modal Footer */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <a
            href="/privacy"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 hover:text-emerald-800 hover:underline"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>{pick('အများပြည်သူဆိုင်ရာ မူဝါဒစာမျက်နှာ (/privacy) ဖွင့်ရန်', 'Open Public Privacy Page (/privacy)', lang)}</span>
          </a>

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition-all active:scale-95 cursor-pointer shadow-xs shrink-0"
          >
            {pick('နားလည်ပါပြီ', 'I Understand', lang)}
          </button>
        </div>
      </div>
    </div>
  );
};
