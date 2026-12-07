import React, { useState, useEffect, useMemo } from 'react';
import { Star, MessageSquareHeart, Plus, Filter, Lightbulb, Bug, Smile, Crown, Trash2, Reply, Sparkles, Search } from 'lucide-react';
import { Feedback, FeedbackCategory, PlanType } from '../types';
import { useAuth } from '../context/AuthContext';
import { subscribeFeedbacks, readFeedbacksCache, replyToFeedback, deleteFeedback } from '../lib/feedbackService';
import { FeedbackModal } from './FeedbackModal';
import { HeadingInfoButton, useHeadingInfo } from './HeadingInfo';
import { ConfirmDialog } from './ConfirmDialog';
import { t, type Lang } from '../utils/i18n';
import { labelOf, pick, pickTpl } from '../utils/i18nText';

interface FeedbackViewProps {
  lang: Lang;
  currentPlan: PlanType;
  onOpenUpgradeModal: () => void;
}

export const FeedbackView: React.FC<FeedbackViewProps> = ({
  lang,
  currentPlan,
  onOpenUpgradeModal,
}) => {
  const { user, isAdmin } = useAuth();
  const [feedbacks, setFeedbacks] = useState<Feedback[]>([]);
  // [v7.6.64] Heading explanation behind an info icon.
  const feedbackInfo = useHeadingInfo();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<FeedbackCategory | 'all'>('all');
  const [selectedScope, setSelectedScope] = useState<'all' | 'mine'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Admin Reply State
  const [replyingFeedbackId, setReplyingFeedbackId] = useState<string | null>(null);
  const [adminReplyText, setAdminReplyText] = useState('');
  const [adminReplyStatus, setAdminReplyStatus] = useState<'reviewed' | 'resolved'>('reviewed');
  // [v7.5.60 N-47] Delete failures must be visible, not silent.
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  useEffect(() => {
    // [phase3] firestore.rules requires isSignedIn() for /feedbacks list.
    // Skip subscribing while in Guest mode so unauthenticated boots never
    // trigger permission-denied console errors.
    if (!user?.uid) {
      setFeedbacks(readFeedbacksCache());
      return;
    }
    // [v7.6.56] The list query is constrained to a branch the
    // rules can prove (public for 'all', own for 'mine', open for
    // admins) — an unconstrained query is denied outright.
    const unsubscribe = subscribeFeedbacks(
      (list) => {
        setFeedbacks(list);
      },
      { scope: selectedScope, userId: user.uid, isAdmin }
    );
    return () => unsubscribe();
  }, [selectedScope, user?.uid, isAdmin]);

  // Compute stats
  // [v7.5.60 M-21] Zero feedback => average is "—", NOT a fake 5.0.
  const stats = useMemo(() => {
    if (feedbacks.length === 0) {
      return { avg: null as number | null, count: 0, starsCount: [0, 0, 0, 0, 0] };
    }
    const total = feedbacks.reduce((acc, f) => acc + (f.rating || 5), 0);
    const avg = Math.round((total / feedbacks.length) * 10) / 10;

    const starsCount = [0, 0, 0, 0, 0];
    feedbacks.forEach((f) => {
      const r = Math.min(Math.max(Math.round(f.rating || 5), 1), 5);
      starsCount[r - 1] += 1;
    });

    return { avg, count: feedbacks.length, starsCount };
  }, [feedbacks]);

  // Filtered list
  const filteredFeedbacks = useMemo(() => {
    return feedbacks.filter((f) => {
      // Scope filter
      if (selectedScope === 'mine' && user?.uid && f.userId !== user.uid) {
        return false;
      }
      // Category filter
      if (selectedCategory !== 'all' && f.category !== selectedCategory) {
        return false;
      }
      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesComment = f.comment.toLowerCase().includes(q);
        const matchesName = f.userName.toLowerCase().includes(q);
        const matchesReply = f.adminReply?.toLowerCase().includes(q);
        if (!matchesComment && !matchesName && !matchesReply) return false;
      }
      return true;
    });
  }, [feedbacks, selectedCategory, selectedScope, searchQuery, user]);

  const handleAdminReplySubmit = async (feedbackId: string) => {
    if (!adminReplyText.trim()) return;
    try {
      await replyToFeedback(feedbackId, adminReplyText, adminReplyStatus);
      setReplyingFeedbackId(null);
      setAdminReplyText('');
    } catch (e) {
      console.error('Error submitting admin reply:', e);
    }
  };

  const handleDelete = (feedbackId: string) => {
    setPendingDeleteId(feedbackId);
  };

  const handleConfirmDelete = async () => {
    if (!pendingDeleteId) return;
    const targetId = pendingDeleteId;
    setPendingDeleteId(null);
    // [v7.5.60 N-47] A failed delete used to vanish silently — surface it.
    setDeleteError(null);
    try {
      await deleteFeedback(targetId);
    } catch (e) {
      console.error('Error deleting feedback:', e);
      setDeleteError(
        pick('ဖျက်၍မရပါ — အင်တာနက်ကို စစ်ပြီး ပြန်ကြိုးစားပါ', 'Could not delete — check your connection and try again', lang)
      );
    }
  };

  const getCategoryBadge = (cat: FeedbackCategory) => {
    switch (cat) {
      case 'app_review':
        return {
          icon: Star,
          label: t('feedback.appReview', lang),
          className: 'bg-amber-100 text-amber-800 border-amber-300',
        };
      case 'feature_request':
        return {
          icon: Lightbulb,
          label: t('feedback.featureRequest', lang),
          className: 'bg-indigo-100 text-indigo-800 border-indigo-300',
        };
      case 'bug_report':
        return {
          icon: Bug,
          label: t('feedback.bugReport', lang),
          className: 'bg-rose-100 text-rose-800 border-rose-300',
        };
      default:
        return {
          icon: Smile,
          label: t('feedback.general', lang),
          className: 'bg-emerald-100 text-emerald-800 border-emerald-300',
        };
    }
  };

  return (
    <div className="space-y-6 pb-12 animate-fadeIn">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-emerald-700 via-teal-700 to-indigo-800 text-white rounded-3xl p-6 sm:p-8 shadow-xl relative overflow-hidden">
        <div className="absolute -right-10 -bottom-10 w-48 h-48 bg-white/10 rounded-full blur-2xl pointer-events-none" />

        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6 relative z-10">
          <div className="space-y-2 max-w-xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-white/20 backdrop-blur-md rounded-full text-xs font-bold text-amber-200 border border-white/20">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{pick('ပြည်သူ့ အသံနှင့် သုံးသပ်ချက်များ', 'User Reviews & Feedback', lang)}</span>
            </div>
            <div className="flex items-center gap-1">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight min-w-0">
                {pick('သုံးသပ်ချက်နှင့် အကြံပြုချက် ကဏ္ဍ', 'Reviews, Feedback & Comments', lang)}
              </h1>
              {/* [v7.6.64] Heading explanation behind an info icon. */}
              <HeadingInfoButton info={feedbackInfo} lang={lang} tone="dark" />
            </div>
            {feedbackInfo.open && (
            <p className="text-xs sm:text-sm text-emerald-100 leading-relaxed">
              {pick('Ngwe Manager ကို အသုံးပြုသူများ၏ အကြံပြုချက်များ ၊ စွမ်းဆောင်ရည်သစ် တောင်းဆိုချက်များနှင့် သုံးသပ်ချက်များကို လွတ်လပ်စွာ ဖတ်ရှု ရေးသားနိုင်ပါသည်။', 'Share your feedback, request new features, report issues, and read community reviews.', lang)}
            </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            className="w-full md:w-auto px-6 py-3 bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold rounded-2xl shadow-lg hover:shadow-xl transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-95"
          >
            <Plus className="w-5 h-5 stroke-[2.5]" />
            <span>{pick('အကြံပြုချက် ပေးပို့မည်', 'Write Review / Feedback', lang)}</span>
          </button>
        </div>
      </div>

      {!user && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium">
          {lang === 'my'
            ? '💡 Guest Mode တွင် အသုံးပြုနေပါသည် — သုံးသပ်ချက်အသစ်များ ကြည့်ရှုရန်နှင့် ပေးပို့ရန် အကောင့်ဝင်ရောက်ပါ။'
            : '💡 You are browsing in Guest Mode — sign in to load live community reviews and submit feedback.'}
        </div>
      )}

      {/* Ratings Breakdown Summary Grid */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
        {/* Rating Score Card */}
        <div className="md:col-span-4 bg-white p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-2xs flex flex-col items-center justify-center text-center space-y-2">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
            {pick('ပျမ်းမျှ အမှတ်ပေး အဆင့်', 'Average User Rating', lang)}
          </span>
          <div className="flex items-baseline gap-2">
            <span className="text-4xl sm:text-5xl font-extrabold font-mono text-slate-900">
              {/* [v7.5.60 M-21] No reviews yet => "—", never a fake 5.0. */}
              {stats.avg === null ? '—' : stats.avg}
            </span>
            <span className="text-sm font-bold text-slate-400 font-mono">/ 5.0</span>
          </div>

          <div className="flex items-center gap-1 my-1">
            {[1, 2, 3, 4, 5].map((s) => (
              <Star
                key={s}
                className={`w-5 h-5 ${
                  stats.avg !== null && s <= Math.round(stats.avg)
                    ? 'fill-amber-400 text-amber-500'
                    : 'fill-slate-100 text-slate-300'
                }`}
              />
            ))}
          </div>

          <span className="text-xs font-semibold text-slate-500">
            {stats.count === 0
              ? (pick('သုံးသပ်ချက် မရှိသေးပါ — ပထမဆုံး ပေးပို့သူ ဖြစ်လာပါ', 'No reviews yet — be the first to share yours', lang))
              : (pickTpl('စုစုပေါင်း သုံးသပ်ချက် ({0}) ခု', 'Based on {0} user reviews', lang, stats.count))}
          </span>
        </div>

        {/* Rating Distribution Progress Bars */}
        <div className="md:col-span-8 bg-white p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-2xs flex flex-col justify-center space-y-2">
          <span className="text-xs font-bold text-slate-700 mb-1">
            {pick('ကြယ်ပွင့် ခွဲဝေမှု (Star Distribution):', 'Rating Breakdown:', lang)}
          </span>
          {[5, 4, 3, 2, 1].map((starIndex) => {
            const countForStar = stats.starsCount[starIndex - 1] || 0;
            const pct = stats.count > 0 ? Math.round((countForStar / stats.count) * 100) : 0;
            return (
              <div key={starIndex} className="flex items-center gap-3 text-xs">
                <div className="flex items-center gap-1 w-12 font-bold font-mono text-slate-700">
                  <span>{starIndex}</span>
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-500" />
                </div>
                <div className="flex-1 h-3 bg-slate-100 rounded-full overflow-hidden border border-slate-200/60">
                  <div
                    className="h-full bg-amber-400 rounded-full transition-all duration-500"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="w-16 text-right font-mono text-slate-500 text-[11px]">
                  {countForStar} ({pct}%)
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Filter Tabs & Search Bar */}
      <div className="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-2xs space-y-3">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          {/* Scope Tabs: All vs Mine */}
          <div className="flex items-center p-1 bg-slate-100 rounded-2xl shrink-0">
            <button
              type="button"
              onClick={() => setSelectedScope('all')}
              className={`flex-1 sm:flex-none px-4 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                selectedScope === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {pick('🌐 ပြည်သူ့ အကြံပြုချက်များ', 'All Reviews', lang)}
            </button>
            {/* [v7.5.60 S-89] Guests have no uid, so the old "mine" filter
                silently showed EVERYONE's feedback. Hide the tab for guests
                instead of leaking other users' reviews. */}
            {user?.uid && (
              <button
                type="button"
                onClick={() => setSelectedScope('mine')}
                className={`flex-1 sm:flex-none px-4 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  selectedScope === 'mine'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {pick('👤 ကျွန်ုပ် ပေးပို့ထားသည်များ', 'My Feedbacks', lang)}
              </button>
            )}
          </div>

          {/* Search Box */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder={
                pick('အကြောင်းအရာ၊ နာမည် ရှာရန်...', 'Search reviews or comments...', lang)
              }
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-medium focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        </div>

        {/* Category Filter Chips - Responsive Wrap */}
        <div className="flex flex-wrap items-center gap-1.5 pb-1 pt-1 text-xs">
          <span className="text-slate-400 font-bold shrink-0 mr-1 flex items-center gap-1">
            <Filter className="w-3.5 h-3.5" />
            <span>{pick('စစ်ထုတ်ရန်:', 'Filter:', lang)}</span>
          </span>

          {[
            { id: 'all', labelMy: 'အားလုံး', labelEn: 'All' },
            { id: 'app_review', labelMy: '⭐ Review', labelEn: 'App Reviews' },
            { id: 'feature_request', labelMy: '💡 Feature Request', labelEn: 'Features' },
            { id: 'bug_report', labelMy: '🐛 Bug Report', labelEn: 'Bugs' },
            { id: 'general', labelMy: '💬 General', labelEn: 'General' },
          ].map((cat) => {
            const isSelected = selectedCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id as any)}
                className={`px-2.5 sm:px-3 py-1.5 rounded-xl font-bold border transition-all cursor-pointer active:scale-95 ${
                  isSelected
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {labelOf(cat, lang)}
              </button>
            );
          })}
        </div>
      </div>

      {/* [v7.5.60 N-47] Visible delete-failure notice (was silent). */}
      {deleteError && (
        <div className="bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold px-4 py-3 rounded-2xl flex items-center justify-between gap-2">
          <span>{deleteError}</span>
          <button type="button" onClick={() => setDeleteError(null)} className="text-rose-600 font-black shrink-0">×</button>
        </div>
      )}

      {/* Feedbacks Cards Feed */}
      <div className="space-y-4">
        {/* [v7.5.60 S-89] Safety net: a guest can never land on "mine"
            (tab is hidden), but if scope is somehow 'mine' without a uid,
            show a sign-in prompt instead of everyone's feedback. */}
        {selectedScope === 'mine' && !user?.uid ? (
          <div className="bg-white rounded-3xl border border-slate-200/80 p-12 text-center space-y-3">
            <MessageSquareHeart className="w-12 h-12 text-slate-300 mx-auto" />
            <h4 className="font-bold text-slate-800 text-base">
              {pick('မိမိပေးပို့ထားတာတွေ ကြည့်ဖို့ အကောင့်ဝင်ပါ', 'Sign in to see your feedback', lang)}
            </h4>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              {pick('Guest အနေဖြင့် မိမိပေးပို့ထားသော အကြံပြုချက်များကိုသာ ကြည့်ရှုနိုင်ရန် အကောင့်ဝင်ရန် လိုအပ်ပါသည်။', 'Please sign in to view only the feedback you submitted.', lang)}
            </p>
          </div>
        ) : filteredFeedbacks.length === 0 ? (
          <div className="bg-white rounded-3xl border border-slate-200/80 p-12 text-center space-y-3">
            <MessageSquareHeart className="w-12 h-12 text-slate-300 mx-auto" />
            <h4 className="font-bold text-slate-800 text-base">
              {pick('မည်သည့် သုံးသပ်ချက်မှ မရှိသေးပါ', 'No Feedback Found', lang)}
            </h4>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              {pick('ပထမဆုံး သုံးသပ်ချက် နှင့် အကြံပြုချက် ပေးပို့သူ ဖြစ်လာပါ!', 'Be the first to share your thoughts and review Ngwe Manager!', lang)}
            </p>
            <button
              type="button"
              onClick={() => setIsModalOpen(true)}
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-2xl shadow-xs transition-all cursor-pointer inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>{pick('အကြံပြုချက် ပေးပို့မည်', 'Write Review', lang)}</span>
            </button>
          </div>
        ) : (
          filteredFeedbacks.map((item) => {
            const badge = getCategoryBadge(item.category);
            const BadgeIcon = badge.icon;
            const isOwner = user?.uid && item.userId === user.uid;

            return (
              <div
                key={item.id}
                className="bg-white p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-2xs space-y-3 hover:border-slate-300 transition-all"
              >
                {/* Card Top Header: User Name, Plan Badge, Stars, Category Badge */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white font-bold flex items-center justify-center text-sm shadow-xs uppercase shrink-0">
                      {item.userName.charAt(0)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-slate-900 text-sm truncate">
                          {item.userName}
                        </span>
                        {item.userPlan === 'premium' && (
                          <span className="px-2 py-0.5 bg-amber-100 text-amber-900 text-[10px] font-extrabold rounded-full flex items-center gap-1 border border-amber-300">
                            <Crown className="w-3 h-3 text-amber-600" />
                            <span>VIP Premium</span>
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-400 font-medium">
                        {new Date(item.createdAt).toLocaleDateString('en-GB', {
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {/* Stars */}
                    <div className="flex items-center gap-0.5 bg-amber-50 px-2.5 py-1 rounded-xl border border-amber-200">
                      {[1, 2, 3, 4, 5].map((s) => (
                        <Star
                          key={s}
                          className={`w-3.5 h-3.5 ${
                            s <= item.rating
                              ? 'fill-amber-400 text-amber-500'
                              : 'fill-slate-100 text-slate-300'
                          }`}
                        />
                      ))}
                    </div>

                    {/* Category Badge */}
                    <div
                      className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold flex items-center gap-1 ${badge.className}`}
                    >
                      <BadgeIcon className="w-3.5 h-3.5" />
                      <span>{badge.label}</span>
                    </div>
                  </div>
                </div>

                {/* Comment Body */}
                <p className="text-slate-800 text-xs sm:text-sm leading-relaxed whitespace-pre-line font-medium break-words">
                  {item.comment}
                </p>

                {/* Admin Reply Section (if exists) */}
                {item.adminReply && (
                  <div className="p-3.5 bg-indigo-50/80 border border-indigo-200 rounded-2xl space-y-1.5 animate-fadeIn">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                        <Crown className="w-4 h-4 text-amber-500 fill-amber-400" />
                        <span>{pick('👑 Admin တုံ့ပြန်ချက် (Admin Reply):', '👑 Admin Reply:', lang)}</span>
                      </span>
                      <span className="flex items-center gap-1.5">
                        {/* [v7.5.60 S-90] Show whether this reply is resolved. */}
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                          item.status === 'resolved'
                            ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                            : 'bg-slate-100 text-slate-600 border-slate-300'
                        }`}>
                          {item.status === 'resolved'
                            ? (pick('✅ ဖြေရှင်းပြီး', 'Resolved', lang))
                            : (pick('👁️ စစ်ဆေးပြီး', 'Reviewed', lang))}
                        </span>
                      {item.adminRepliedAt && (
                        <span className="text-[10px] text-indigo-400 font-mono">
                          {new Date(item.adminRepliedAt).toLocaleDateString('en-GB')}
                        </span>
                      )}
                      </span>
                    </div>
                    <p className="text-xs text-indigo-900 font-semibold leading-relaxed break-words">
                      {item.adminReply}
                    </p>
                  </div>
                )}

                {/* Footer Controls (Admin or Owner) */}
                {(isAdmin || isOwner) && (
                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 text-xs">
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => {
                          setReplyingFeedbackId(item.id);
                          setAdminReplyText(item.adminReply || '');
                          setAdminReplyStatus(item.status === 'resolved' ? 'resolved' : 'reviewed');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <Reply className="w-3.5 h-3.5" />
                        <span>{pick('Admin ပြန်ကြားမည်', 'Admin Reply', lang)}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-colors cursor-pointer"
                      title="Delete feedback"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Admin Reply Inline Form */}
                {replyingFeedbackId === item.id && (
                  <div className="p-3 bg-slate-900 text-white rounded-2xl space-y-2 animate-fadeIn mt-2">
                    <div className="flex items-center justify-between text-xs font-bold text-amber-300">
                      <span>{pick('👑 Admin တုံ့ပြန်ချက် ရေးသားရန်:', '👑 Write Admin Reply:', lang)}</span>
                      <button
                        type="button"
                        onClick={() => setReplyingFeedbackId(null)}
                        className="text-slate-400 hover:text-white"
                      >
                        ✕
                      </button>
                    </div>

                    <textarea
                      rows={2}
                      value={adminReplyText}
                      onChange={(e) => setAdminReplyText(e.target.value)}
                      placeholder="Type admin response..."
                      className="w-full p-2 bg-slate-800 border border-slate-700 rounded-xl text-white text-xs focus:outline-none focus:border-amber-400"
                    />

                    {/* [v7.5.60 S-90] Status toggle — without it every reply
                        stayed 'reviewed' forever and nothing could ever be
                        marked resolved. */}
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold text-slate-400">
                        {pick('အခြေအနေ:', 'Status:', lang)}
                      </span>
                      <div className="flex items-center p-0.5 bg-slate-800 border border-slate-700 rounded-xl">
                        <button
                          type="button"
                          onClick={() => setAdminReplyStatus('reviewed')}
                          className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                            adminReplyStatus === 'reviewed'
                              ? 'bg-white text-slate-900'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {pick('👁️ စစ်ဆေးပြီး', 'Reviewed', lang)}
                        </button>
                        <button
                          type="button"
                          onClick={() => setAdminReplyStatus('resolved')}
                          className={`px-3 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                            adminReplyStatus === 'resolved'
                              ? 'bg-emerald-500 text-white'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {pick('✅ ဖြေရှင်းပြီး', 'Resolved', lang)}
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => handleAdminReplySubmit(item.id)}
                        className="px-4 py-1.5 bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold rounded-xl text-xs cursor-pointer"
                      >
                        {pick('ပြန်ကြားချက် သိမ်းဆည်းမည်', 'Save Reply', lang)}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Modal for creating feedback */}
      <FeedbackModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        lang={lang}
        currentPlan={currentPlan}
      />

      <ConfirmDialog
        isOpen={!!pendingDeleteId}
        variant="danger"
        title={lang === 'my' ? 'Feedback ဖျက်မည်' : 'Delete Feedback'}
        message={pick('ဤ Feedback ကို ဖျက်ရန် သေချာပါသလား။', 'Delete this feedback?', lang)}
        confirmLabel={pick('ဖျက်မည်', 'Delete', lang)}
        cancelLabel={lang === 'my' ? 'မဖျက်တော့ပါ' : 'Cancel'}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setPendingDeleteId(null)}
      />
    </div>
  );
};
