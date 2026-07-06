import { useState, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import type { AnalysisResult } from '../types';
import { api } from '../api/client';

interface Props {
  diaryId: number;
}

function formatDate(dateStr: string): { day: string; month: string; weekday: string; raw: string } {
  const d = new Date(dateStr + 'T00:00:00');
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return {
    day: String(d.getDate()).padStart(2, '0'),
    month: `${d.getFullYear()} / ${String(d.getMonth() + 1).padStart(2, '0')}`,
    weekday: weekdays[d.getDay()],
    raw: dateStr,
  };
}

export default function ReportView({ diaryId }: Props) {
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [error, setError] = useState('');
  const [notAnalyzed, setNotAnalyzed] = useState(false);
  const [dateInfo, setDateInfo] = useState<ReturnType<typeof formatDate> | null>(null);
  const [diaryContent, setDiaryContent] = useState('');
  const [editingDate, setEditingDate] = useState(false);
  const [newDate, setNewDate] = useState('');
  const [dateSaving, setDateSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      setLoading(true);
      setError('');
      setNotAnalyzed(false);
      try {
        const diary = await api.getDiary(diaryId);
        if (cancelled) return;
        setDateInfo(formatDate(diary.date));
        setDiaryContent(diary.content || '');

        // 必须先清空 analysis，避免切换日记时残留旧数据
        setAnalysis(null);
        setNotAnalyzed(false);

        const existing = await api.getAnalysis(diaryId).catch(() => null);
        if (cancelled) return;
        if (existing) {
          setAnalysis(existing);
          setNotAnalyzed(false);
        } else {
          setNotAnalyzed(true);
        }
      } catch (e) {
        if (!cancelled) setError((e as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    init();
    return () => { cancelled = true; };
  }, [diaryId]);

  const handleSaveDate = async () => {
    if (!newDate) return;
    setDateSaving(true);
    try {
      await api.updateDiary(diaryId, { date: newDate });
      setDateInfo(formatDate(newDate));
      setEditingDate(false);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setDateSaving(false);
    }
  };

  const openDateEditor = () => {
    if (!dateInfo) return;
    setNewDate(dateInfo.raw);
    setEditingDate(true);
  };

  const handleStartAnalysis = async () => {
    setAnalyzing(true);
    setError('');
    try {
      const result = await api.analyzeDiary(diaryId);
      setAnalysis(result);
      setNotAnalyzed(false);
    } catch (e) {
      setError((e as Error).message);
      if ((e as Error).message.includes('API')) {
        setError('请先在设置中配置 DeepSeek API Key');
      }
    } finally {
      setAnalyzing(false);
    }
  };

  const keywords = analysis ? analysis.keywords.split('·').map((k) => k.trim()).filter(Boolean) : [];

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-3xl mx-auto p-3 sm:p-6 space-y-3 sm:space-y-4">

        {/* ========== 加载状态 ========== */}
        {loading && (
          <div className="flex items-center justify-center py-20">
            <div className="flex flex-col items-center gap-3">
              <div className="w-10 h-10 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin" />
              <span className="text-sm text-gray-400">加载中...</span>
            </div>
          </div>
        )}

        {/* ========== 错误状态 ========== */}
        {!loading && error && (
          <div className="flex items-center justify-center py-20">
            <div className="text-center max-w-sm">
              <div className="text-4xl mb-4">😕</div>
              <p className="text-gray-700 font-medium mb-2">加载失败</p>
              <p className="text-sm text-gray-400 mb-6">{error}</p>
              {diaryContent && (
                <button
                  onClick={handleStartAnalysis}
                  className="px-6 py-2.5 bg-indigo-500 text-white rounded-xl text-sm font-medium hover:bg-indigo-600 transition-colors shadow-sm"
                >
                  重试
                </button>
              )}
            </div>
          </div>
        )}

        {/* ========== 日记原文（可折叠）— 始终显示 ========== */}
        {!loading && !error && diaryContent && (
          <details className="bg-white rounded-xl sm:rounded-2xl shadow-sm border border-[var(--border)] overflow-hidden animate-fade-up group">
            <summary className="px-5 sm:px-8 py-3 sm:py-4 cursor-pointer select-none text-sm font-medium text-gray-400 hover:text-gray-600 transition-colors flex items-center gap-2">
              <svg className="w-4 h-4 transition-transform duration-200 group-open:rotate-90 text-gray-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                <polyline points="9 18 15 12 9 6" />
              </svg>
              日记原文
            </summary>
            <div className="px-5 sm:px-8 pb-5 sm:pb-6 border-t border-[var(--border)] pt-4 sm:pt-5">
              <div className="prose prose-sm max-w-none text-gray-600 font-diary leading-relaxed">
                <ReactMarkdown>{diaryContent}</ReactMarkdown>
              </div>
            </div>
          </details>
        )}

        {/* ========== 日期标题卡片（始终显示） ========== */}
        {!loading && !error && dateInfo && (
          <div className="relative bg-white rounded-xl sm:rounded-2xl shadow-md border border-[var(--border)] overflow-hidden animate-fade-up">
            <div className="flex items-start justify-between p-5 sm:p-8 pb-3 sm:pb-4">
              <div className="group cursor-pointer" onClick={openDateEditor} title="点击修改日期">
                <div className="text-5xl sm:text-7xl font-bold text-gray-800 tracking-tight leading-none group-hover:text-indigo-500 transition-colors">
                  {dateInfo.day}
                </div>
                <div className="flex items-center gap-2 mt-1.5 sm:mt-2">
                  <span className="text-xs sm:text-sm text-gray-400 font-medium tracking-wide group-hover:text-indigo-400 transition-colors">
                    {dateInfo.month}
                  </span>
                  <span className="w-1 h-1 rounded-full bg-indigo-300 group-hover:bg-indigo-400 transition-colors" />
                  <span className="text-xs sm:text-sm text-indigo-400 font-medium group-hover:text-indigo-500 transition-colors">{dateInfo.weekday}</span>
                </div>
              </div>

              {analysis && (
                <span className="px-2.5 py-1 sm:px-3 sm:py-1.5 bg-indigo-50 text-indigo-500 text-[11px] sm:text-xs font-medium rounded-full">
                  AI 分析
                </span>
              )}
              {notAnalyzed && !analyzing && (
                <span className="px-2.5 py-1 sm:px-3 sm:py-1.5 bg-gray-50 text-gray-400 text-[11px] sm:text-xs font-medium rounded-full">
                  待分析
                </span>
              )}
            </div>

            {/* ---- 分析中 ---- */}
            {analyzing && (
              <div className="px-5 sm:px-8 pb-8 sm:pb-10">
                <div className="border-t border-dashed border-[var(--border)] pt-8 sm:pt-10">
                  <div className="text-center">
                    <div className="w-10 h-10 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
                    <p className="text-gray-500 font-medium text-sm">AI 正在认真阅读你的日记...</p>
                    <p className="text-xs text-gray-400 mt-1">这可能需要几秒钟</p>
                  </div>
                </div>
              </div>
            )}

            {/* ---- 未分析 ---- */}
            {notAnalyzed && !analyzing && (
              <div className="px-5 sm:px-8 pb-8 sm:pb-10">
                <div className="border-t border-dashed border-[var(--border)] pt-8 sm:pt-10">
                  <div className="text-center">
                    <div className="text-4xl sm:text-5xl mb-4">🔍</div>
                    <p className="text-gray-700 font-medium mb-2">这篇日记还没有 AI 分析</p>
                    <p className="text-sm text-gray-400 mb-5 leading-relaxed">
                      让 AI 陪伴者阅读你的日记，提炼关键词语、挖掘深层线索，<br className="hidden sm:inline" />并送上温暖的回应与陪伴
                    </p>
                    <button
                      onClick={handleStartAnalysis}
                      className="px-6 sm:px-8 py-2.5 sm:py-3 bg-indigo-500 text-white rounded-xl text-sm font-semibold hover:bg-indigo-600 transition-all shadow-md hover:shadow-lg active:scale-95"
                    >
                      ✨ 开始 AI 分析
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ---- 已有分析结果 ---- */}
            {analysis && (
              <>
                {/* 关键词 */}
                {keywords.length > 0 && (
                  <div className="px-5 sm:px-8 pb-4 sm:pb-6 animate-fade-up animate-fade-up-1">
                    <div className="flex flex-wrap gap-1.5 sm:gap-2">
                      {keywords.map((kw, i) => (
                        <span
                          key={i}
                          className="px-3 sm:px-4 py-1.5 sm:py-2 bg-[var(--accent-soft)] text-indigo-600 rounded-full text-xs sm:text-sm font-medium tracking-wide"
                        >
                          {kw}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="mx-5 sm:mx-8 border-t border-dashed border-[var(--border)]" />

                {/* 洞察 */}
                <div className="px-5 sm:px-8 py-4 sm:py-6 animate-fade-up animate-fade-up-2">
                  <h3 className="flex items-center gap-2 text-[10px] sm:text-xs font-semibold text-gray-400 uppercase tracking-widest mb-3 sm:mb-4">
                    <span className="w-1 h-3 sm:h-4 rounded-full bg-amber-400 inline-block" />
                    洞察
                  </h3>
                  <div className="text-[13px] sm:text-sm text-gray-600 leading-relaxed whitespace-pre-wrap font-diary">
                    {analysis.clues}
                  </div>
                </div>

                <div className="mx-5 sm:mx-8 border-t border-dashed border-[var(--border)]" />

                {/* 建议与安慰 */}
                <div className="px-5 sm:px-8 py-4 sm:py-6 animate-fade-up animate-fade-up-3">
                  <h3 className="flex items-center gap-2 text-[10px] sm:text-xs font-semibold text-gray-400 uppercase tracking-widest mb-3 sm:mb-4">
                    <span className="w-1 h-3 sm:h-4 rounded-full bg-rose-400 inline-block" />
                    建议与安慰
                  </h3>
                  <div className="text-[13px] sm:text-sm text-gray-600 leading-relaxed whitespace-pre-wrap font-diary">
                    {analysis.advice}
                  </div>
                </div>

                {/* 名言 */}
                {analysis.quote && (
                  <>
                    <div className="mx-5 sm:mx-8 border-t border-dashed border-[var(--border)]" />
                    <div className="px-5 sm:px-8 py-4 sm:py-6 animate-fade-up animate-fade-up-4">
                      <div className="relative bg-gradient-to-r from-amber-50 to-orange-50 rounded-xl sm:rounded-2xl p-4 sm:p-6 border border-amber-100/60">
                        <span className="absolute -top-2 sm:-top-3 -left-1 sm:-left-1 text-4xl sm:text-5xl text-amber-200 select-none leading-none">
                          &ldquo;
                        </span>
                        <blockquote className="relative text-[13px] sm:text-base text-gray-600 italic leading-relaxed font-diary pt-1 sm:pt-2 pl-1 sm:pl-2">
                          {analysis.quote}
                        </blockquote>
                        {analysis.quote_author && (
                          <p className="text-right text-[11px] sm:text-xs text-gray-400 mt-2 sm:mt-3 font-medium tracking-wide pr-0 sm:pr-1">
                            —— {analysis.quote_author}
                          </p>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        )}

        {/* ---- 重新分析 ---- */}
        {analysis && (
          <div className="text-center pb-2 sm:pb-4">
            <button
              onClick={handleStartAnalysis}
              className="text-xs text-gray-400 hover:text-indigo-500 transition-colors underline underline-offset-4"
            >
              重新分析
            </button>
          </div>
        )}

        {/* ---- 日期修改弹窗 ---- */}
        {editingDate && (
          <div className="fixed inset-0 bg-black/20 backdrop-blur-sm flex items-center justify-center z-50 p-4" onClick={() => setEditingDate(false)}>
            <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 animate-fade-up" onClick={(e) => e.stopPropagation()}>
              <h3 className="text-base font-bold text-gray-800 mb-4">修改日期</h3>
              <input
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="w-full px-4 py-2.5 border border-gray-200 rounded-xl text-sm outline-none focus:border-indigo-300 transition-colors mb-4"
              />
              <div className="flex gap-3 justify-end">
                <button
                  onClick={() => setEditingDate(false)}
                  className="px-4 py-2 text-sm text-gray-500 hover:text-gray-700 rounded-xl transition-colors"
                >
                  取消
                </button>
                <button
                  onClick={handleSaveDate}
                  disabled={dateSaving || !newDate}
                  className="px-5 py-2 bg-indigo-500 text-white rounded-xl text-sm font-semibold hover:bg-indigo-600 disabled:opacity-40 transition-all"
                >
                  {dateSaving ? '保存中...' : '保存'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
