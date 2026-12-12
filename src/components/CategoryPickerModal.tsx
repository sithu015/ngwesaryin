import React, { useState, useMemo, useEffect } from 'react';
import { X, Search, Plus, Lock, Check, ChevronRight } from 'lucide-react';
import { Category, PlanType, SubCategory, Transaction, TransactionType } from '../types';
import { CategoryTile } from './CategoryIcon';
import { resolveSubCategoryIconValue } from '../utils/categoryPictures';
import { sortCategoriesByFrequency, sortSubCategoriesByFrequency } from '../utils/categoryFrequency';
import type { Lang } from '../utils/i18n';
import { nameOf, pick } from '../utils/i18nText';
import { useDialogFocus } from '../hooks/useDialogFocus';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  categories: Category[];
  selectedCategoryId: string;
  selectedSubCategoryId?: string;
  onSelect: (categoryId: string, subCategoryId?: string) => void;
  currentType?: TransactionType;
  lang: Lang;
  plan: PlanType;
  onOpenUpgrade: () => void;
  onAddSubCategory?: (categoryId: string, subCategory: Omit<SubCategory, 'id'>) => void;
  onManageCategories?: () => void;
  allTransactions?: Transaction[];
}

// [v7.0.4] Canonical transfer sub-categories — self-healing fallback.
const FALLBACK_TRANSFER_SUBS: { id: string; name: string; nameEn: string }[] = [
  { id: 'sub_tf_out', name: 'ငွေလွှဲထွက်', nameEn: 'Transfer Out' },
  { id: 'sub_tf_in',  name: 'ငွေလွှဲဝင်',  nameEn: 'Transfer In' },
];

export const CategoryPickerModal: React.FC<Props> = ({
  isOpen, onClose, categories, selectedCategoryId, selectedSubCategoryId,
  onSelect, currentType = 'expense', lang, plan, onOpenUpgrade,
  onAddSubCategory, onManageCategories, allTransactions,
}) => {
  const dialogRef = React.useRef<HTMLDivElement>(null);
  useDialogFocus(isOpen, dialogRef, onClose);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTypeTab, setActiveTypeTab] = useState<TransactionType>(currentType);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [addingSubForCatId, setAddingSubForCatId] = useState<string | null>(null);
  const [newSubName, setNewSubName] = useState('');

  useEffect(() => {
    if (isOpen) {
      setActiveTypeTab(currentType);
      setSearchQuery('');
      setExpandedIds(new Set());
      setAddingSubForCatId(null);
      setNewSubName('');
    }
  }, [isOpen, currentType]);

  const isSearching = searchQuery.trim().length > 0;

  // Frequency sort — most-used category first. Counts are scoped
  // to the active type tab (transfer counts on both tabs); see
  // utils/categoryFrequency. Switching tabs re-sorts.
  const sortedCategories = useMemo(() => {
    return sortCategoriesByFrequency(categories, allTransactions, activeTypeTab, lang);
  }, [categories, allTransactions, activeTypeTab, lang]);

  const filteredCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedCategories.filter((cat) => {
      const isTransferCat = cat.id === 'cat_transfer' ||
        (cat.name && cat.name.includes('ငွေလွဲ')) ||
        (cat.nameEn && cat.nameEn.toLowerCase().includes('transfer'));
      const typeMatches = cat.type === activeTypeTab || isTransferCat;
      if (!q) return typeMatches;
      const nameMatch = (cat.name && cat.name.toLowerCase().includes(q)) ||
        (cat.nameEn && cat.nameEn.toLowerCase().includes(q));
      const subMatch = cat.subCategories?.some((sub) =>
        (sub.name && sub.name.toLowerCase().includes(q)) ||
        (sub.nameEn && sub.nameEn.toLowerCase().includes(q)));
      return typeMatches && (nameMatch || subMatch);
    });
  }, [sortedCategories, activeTypeTab, searchQuery]);

  if (!isOpen) return null;

  const isLocked = (cat: Category) => cat.isCustom && plan !== 'premium';

  const toggleExpand = (catId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(catId)) next.delete(catId); else next.add(catId);
      return next;
    });
  };

  const handleSelectMainOnly = (cat: Category) => {
    if (isLocked(cat)) { onOpenUpgrade(); return; }
    onSelect(cat.id, '');
    onClose();
  };

  const handleSelectSub = (cat: Category, sub: SubCategory) => {
    if (isLocked(cat)) { onOpenUpgrade(); return; }
    onSelect(cat.id, sub.id);
    onClose();
  };

  const handleCreateSub = (categoryId: string) => {
    if (!newSubName.trim()) return;
    if (plan !== 'premium') { onOpenUpgrade(); return; }
    if (onAddSubCategory) {
      onAddSubCategory(categoryId, {
        name: newSubName.trim(), nameEn: newSubName.trim(), isCustom: true,
      });
      setNewSubName(''); setAddingSubForCatId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-4" onClick={(event) => { event.stopPropagation(); onClose(); }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label={pick('ကဏ္ဍ ရွေးချယ်ရန်', 'Select category', lang)} className="bg-white w-full sm:max-w-md rounded-3xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden" onClick={(e) => e.stopPropagation()}>

        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between shrink-0">
          <h3 className="font-bold text-slate-900 text-base">
            {pick('ကဏ္ဍ ရွေးချယ်ရန်', 'Select category', lang)}
          </h3>
          <button type="button" onClick={onClose} aria-label={pick('ပိတ်မည်', 'Close category picker', lang)} className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-500">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-3 pt-3 pb-2 shrink-0 space-y-2">
          <div className="flex gap-1 bg-slate-100 p-1 rounded-full">
            {(['expense', 'income'] as const).map((t) => {
              const isActive = activeTypeTab === t;
              return (
                <button key={t} type="button"
                  onClick={() => { setActiveTypeTab(t); setExpandedIds(new Set()); }}
                  className={'flex-1 py-2 rounded-full text-xs font-bold transition-colors ' +
                    (isActive ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500')}>
                  {t === 'expense'
                    ? (pick('ထွက်ငွေ', 'Expense', lang))
                    : (pick('ဝင်ငွေ', 'Income', lang))}
                </button>
              );
            })}
          </div>
          {/* [v7.5.60 S4] Search belongs at the top, right under the
              tabs — it used to sit in the footer, below the whole list. */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input type="text"
              placeholder={pick('ရှာဖွေရန်...', 'Search', lang)}
              aria-label={pick('ကဏ္ဍ ရှာဖွေရန်', 'Search categories', lang)}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-8 py-2.5 text-base bg-slate-100 border-0 rounded-full focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:bg-white" />
            {searchQuery && (
              <button type="button" onClick={() => setSearchQuery('')}
                aria-label={pick('ရှာဖွေမှု ရှင်းမည်', 'Clear search', lang)}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-slate-200 flex items-center justify-center">
                <X className="w-3 h-3 text-slate-500" />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto overflow-x-hidden px-3 pb-2 space-y-2">
          {onManageCategories && (
            <button type="button"
              onClick={() => { onClose(); onManageCategories(); }}
              className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl bg-emerald-50 hover:bg-emerald-100 border-2 border-dashed border-emerald-300 text-emerald-700 font-bold text-sm transition-colors">
              <Plus className="w-4 h-4" strokeWidth={2.5} />
              {pick('ကဏ္ဍအသစ် ထည်မည်', 'New category', lang)}
            </button>
          )}

          {filteredCategories.length === 0 && (
            <div className="py-12 text-center text-slate-400">
              <Search className="w-10 h-10 mx-auto mb-3 opacity-40" />
              <p className="text-sm font-medium">
                {pick('ရှာဖွေမှု ရလဒ် မတွေ့ပါ', 'No matching categories', lang)}
              </p>
            </div>
          )}

          {filteredCategories.map((cat) => {
            const hasSubs = (cat.subCategories?.length || 0) > 0;
            const isExpanded = isSearching || expandedIds.has(cat.id);
            const isCatSelected = selectedCategoryId === cat.id && !selectedSubCategoryId;
            const locked = isLocked(cat);
            const catName = nameOf(cat, lang);

            return (
              <div key={cat.id} className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
                <button type="button"
                  onClick={() => {
                    if (locked) { onOpenUpgrade(); return; }
                    if (hasSubs) toggleExpand(cat.id);
                    else handleSelectMainOnly(cat);
                  }}
                  className={'w-full flex items-center gap-3 px-4 py-3.5 text-left transition-colors active:bg-slate-50 ' +
                    (isCatSelected ? 'bg-emerald-50/60' : 'hover:bg-slate-50')}>

                  <CategoryTile
                    categoryId={cat.id}
                    icon={cat.icon}
                    color={cat.color || '#10B981'}
                    sizeClassName="w-10 h-10"
                    roundedClassName="rounded-xl"
                    iconClassName="w-5 h-5"
                    extraClassName="text-white"
                  />

                  <div className="flex-1 min-w-0">
                    <div className={'text-sm font-bold truncate ' + (isCatSelected ? 'text-emerald-800' : 'text-slate-900')}>
                      {catName}
                    </div>
                    {hasSubs && !isExpanded && (
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {cat.subCategories!.length} {pick('ကဏ္ဍခွဲ', 'items', lang)}
                      </div>
                    )}
                  </div>

                  {locked && <Lock className="w-3.5 h-3.5 text-amber-600 shrink-0" />}
                  {isCatSelected && <Check className="w-4 h-4 text-emerald-600 shrink-0" />}
                  {hasSubs && !isSearching && (
                    <ChevronRight className={'w-4 h-4 text-slate-400 shrink-0 transition-transform ' + (isExpanded ? 'rotate-90' : '')} />
                  )}
                </button>

                {isExpanded && hasSubs && (
                  <div className="relative pl-4 pr-3 pb-3 space-y-1">
                    <div className="absolute left-[26px] top-0 bottom-4 w-px bg-slate-200" />

                    {/* [v7.5.60 S4] A category with sub-categories can now
                        be picked on its own ("General") — before, tapping
                        it only expanded the list and a sub-category was
                        forced. [v7.5.61] Label shortened — "(ကဏ္ဍခွဲမရှိ)"
                        in every category was noisy; "အထွေထွေ" says it. */}
                    <button type="button"
                      onClick={() => handleSelectMainOnly(cat)}
                      className={'relative w-full flex items-center gap-3 pl-3 pr-3 py-2.5 rounded-xl text-left transition-colors ' +
                        (isCatSelected ? 'bg-emerald-100/70' : 'hover:bg-slate-50')}>
                      <div className="absolute left-[-14px] top-1/2 w-3 h-px bg-slate-200" />
                      <CategoryTile
                        categoryId={cat.id}
                        icon={cat.icon}
                        color={cat.color || '#94A3B8'}
                        sizeClassName="w-7 h-7"
                        roundedClassName="rounded-lg"
                        iconClassName="w-3.5 h-3.5"
                        extraClassName="text-white"
                      />
                      <span className={'flex-1 text-xs font-semibold truncate ' +
                        (isCatSelected ? 'text-emerald-800' : 'text-slate-700')}>
                        {pick('အထွေထွေ', 'General', lang)}
                      </span>
                      {isCatSelected && <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                    </button>

                    {((cat.id === 'cat_transfer'
                      ? FALLBACK_TRANSFER_SUBS.map((s) => ({ ...s, isCustom: false } as any))
                      : sortSubCategoriesByFrequency(cat.subCategories || [], allTransactions, cat.id, activeTypeTab, lang)
                    ) as typeof cat.subCategories || []).filter((sub) => {
                      if (cat.id !== 'cat_transfer') return true;
                      // [v7.0.2] ID-only — Burmese Unicode combining marks make name.includes unreliable
                      if (activeTypeTab === 'expense') return sub.id === 'sub_tf_out';
                      return sub.id === 'sub_tf_in';
                    }).map((sub) => {
                      const isSubSelected = selectedCategoryId === cat.id && selectedSubCategoryId === sub.id;
                      const subName = nameOf(sub, lang);

                      return (
                        <button key={sub.id} type="button"
                          onClick={() => handleSelectSub(cat, sub)}
                          className={'relative w-full flex items-center gap-3 pl-3 pr-3 py-2.5 rounded-xl text-left transition-colors ' +
                            (isSubSelected ? 'bg-emerald-100/70' : 'hover:bg-slate-50')}>

                          <div className="absolute left-[-14px] top-1/2 w-3 h-px bg-slate-200" />

                          {/* [v7.6.48] Sub-category's own resolved icon
                              (own icon, else default map, else parent). No
                              categoryId: a lucide sub icon must not be
                              overridden by the parent pictorial. */}
                          <CategoryTile
                            icon={resolveSubCategoryIconValue(sub, cat)}
                            color={cat.color || '#94A3B8'}
                            sizeClassName="w-7 h-7"
                            roundedClassName="rounded-lg"
                            iconClassName="w-3.5 h-3.5"
                            extraClassName="text-white"
                          />

                          <span className={'flex-1 text-xs font-semibold truncate ' +
                            (isSubSelected ? 'text-emerald-800' : 'text-slate-700')}>
                            {subName}
                          </span>

                          {isSubSelected && <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                        </button>
                      );
                    })}

                    {plan === 'premium' && onAddSubCategory && (
                      addingSubForCatId === cat.id ? (
                        <div className="relative flex gap-1.5 pt-1 pl-3">
                          <input type="text" autoFocus value={newSubName}
                            onChange={(e) => setNewSubName(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleCreateSub(cat.id); } }}
                            placeholder={pick('ကဏ္ဍခွဲ အမည်...', 'New sub...', lang)}
                            className="flex-1 min-w-0 px-2.5 py-1.5 text-sm bg-white border border-emerald-300 rounded-lg focus:outline-none focus:ring-1 focus:ring-emerald-500" />
                          <button type="button" onClick={() => handleCreateSub(cat.id)}
                            className="px-3 py-1.5 bg-emerald-600 text-white rounded-lg text-xs font-bold shrink-0">
                            {pick('ထည်', 'Add', lang)}
                          </button>
                          <button type="button"
                            onClick={() => { setAddingSubForCatId(null); setNewSubName(''); }}
                            className="px-2 py-1.5 text-slate-500 text-xs shrink-0">{'✕'}</button>
                        </div>
                      ) : (
                        <button type="button" onClick={() => setAddingSubForCatId(cat.id)}
                          className="relative flex items-center gap-1.5 pl-3 py-1.5 text-[11px] font-bold text-emerald-700 hover:text-emerald-900">
                          <Plus className="w-3 h-3" />
                          {pick('ကဏ္ဍခွဲ ထည်', 'Add sub', lang)}
                        </button>
                      )
                    )}
                  </div>
                )}
              </div>
            );
          })}

          <div className="h-2" />
        </div>
      </div>
    </div>
  );
};
