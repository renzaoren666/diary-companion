import { useState, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import type { AnalysisResult } from '../types';
import { api, ApiError } from '../api/client';
import { formatDate } from '../utils/date';
import { needsApiSettings } from '../utils/ai';

interface Props {
  diaryId: number;
  aiReady: boolean;
  onOpenSettings: () => void;
}

export default function ReportView({ diaryId, aiReady, onOpenSettings }: Props) {
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  // 日记本身加载失败（整页错误）与 AI 分析失败（仅分析区内联提示）分开处理
  const [loadError, setLoadError] = useState('');
  const [analysisError, setAnalysisError] = useState<{ message: string; code?: string } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [notAnalyzed, setNotAnalyzed] = useState(false);
  const [dateInfo, setDateInfo] = useState<ReturnType<typeof formatDate> | null>(null);
  const [diaryContent, setDiaryContent] = useState('');
  const [editingDate, setEditingDate] = useState(false);
  const [newDate, setNewDate] = useState('');
  const [dateSaving, setDateSaving] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [extractMessage, setExtractMessage] = useState('');

  const handleExtractMemories = async () => {
    setExtracting(true);
    setExtractMessage('');
    try {
      const result = await api.extractMemories(diaryId);
      setExtractMessage(result.already_processed ? '这篇日记已提取过记忆。' : `已自动保存 ${result.added} 条记忆。`);
    } catch (e) {
      setExtractMessage(`提取失败：${(e as Error).message}`);
    } finally {
      setExtracting(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      setLoading(true);
      setLoadError('');
      setAnalysisError(null);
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
        if (!cancelled) setLoadError((e as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    init();
    return () => { cancelled = true; };
  }, [diaryId, reloadKey]);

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
    if (!aiReady) {
      setAnalysisError({
        message: '还没有配置 AI 服务：请在右上角「设置 → API 设置」中填写厂商信息后重试',
        code: 'api_key_missing',
      });
      return;
    }
    setAnalyzing(true);
    setAnalysisError(null);
    try {
      const result = await api.analyzeDiary(diaryId, Boolean(analysis));
      setAnalysis(result);
      setNotAnalyzed(false);
    } catch (e) {
      // 分析失败只影响分析区，不隐藏日记原文
      const err = e as ApiError;
      setAnalysisError({ message: err.message || '分析失败，请稍后重试', code: err.code });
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
              <div className="w-10 h-10 border-2 border-cinnabar border-t-transparent rounded-full animate-spin" />
              <span className="text-sm text-ink-faint tracking-wider">展信中...</span>
            </div>
          </div>
        )}

        {/* ========== 日记加载失败（整页错误） ========== */}
        {!loading && loadError && (
          <div className="flex items-center justify-center py-20">
            <div className="text-center max-w-sm">
              <div className="text-4xl mb-4">😕</div>
              <p className="text-ink font-medium mb-2">日记加载失败</p>
              <p className="text-sm text-ink-faint mb-6">{loadError}</p>
              <button
                onClick={() => setReloadKey((k) => k + 1)}
                className="px-6 py-2.5 bg-cinnabar text-[#f7efe2] rounded-xl text-sm font-semibold hover:bg-cinnabar-deep transition-colors shadow-sm"
              >
                重试
              </button>
            </div>
          </div>
        )}

        {/* ========== 信笺（日期 + 原文 + 分析）— 始终显示 ========== */}
        {!loading && !loadError && dateInfo && (
          <article className="relative bg-card rounded-xl sm:rounded-2xl shadow-md border border-line overflow-hidden">
            {/* 顶部朱砂栏 */}
            <div className="h-1 bg-gradient-to-r from-cinnabar to-gold" />

            {/* 信头 */}
            <header className="flex items-start justify-between px-5 sm:px-8 pt-5 sm:pt-7 pb-2 sm:pb-3">
              <div className="group cursor-pointer" onClick={openDateEditor} title="点击修改日期">
                <div className="text-5xl sm:text-7xl font-bold text-ink tracking-tight leading-none group-hover:text-cinnabar transition-colors">
                  {dateInfo.day}
                </div>
                <div className="flex items-center gap-2 mt-1.5 sm:mt-2">
                  <span className="text-xs sm:text-sm text-ink-faint font-medium tracking-wide group-hover:text-cinnabar transition-colors">
                    {dateInfo.month}
                  </span>
                  <span className="w-1 h-1 rotate-45 bg-cinnabar inline-block" />
                  <span className="text-xs sm:text-sm text-cinnabar font-medium group-hover:text-cinnabar-deep transition-colors">{dateInfo.weekday}</span>
                </div>
              </div>

              <div className="flex flex-col items-end gap-1.5 shrink-0">
                {analysis && (
                  <button
                    onClick={() => void handleStartAnalysis()}
                    disabled={analyzing}
                    title="重新调用 AI 分析这篇日记"
                    className="px-2.5 py-1 sm:px-3 sm:py-1.5 bg-cinnabar-soft text-cinnabar-deep text-[11px] sm:text-xs font-medium rounded-full hover:bg-paper-warm disabled:opacity-50"
                  >
                    {analyzing ? '分析中…' : 'AI 分析'}
                  </button>
                )}
                {notAnalyzed && !analyzing && (
                  <span className="px-2.5 py-1 sm:px-3 sm:py-1.5 bg-paper-warm text-ink-faint text-[11px] sm:text-xs font-medium rounded-full">
                    待分析
                  </span>
                )}
              </div>
            </header>

            {/* 日记原文（可折叠） */}
            {diaryContent && (
              <details className="group border-t border-dashed border-line mt-2">
                <summary className="px-5 sm:px-8 py-3 cursor-pointer select-none text-sm font-medium text-ink-faint hover:text-ink transition-colors flex items-center gap-2">
                  <svg className="w-4 h-4 transition-transform duration-200 group-open:rotate-90 text-ink-faint" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                    <polyline points="9 18 15 12 9 6" />
                  </svg>
                  日记原文
                </summary>
                <div className="px-5 sm:px-8 pb-5 sm:pb-6 pt-3 sm:pt-4">
                  <div className="md font-diary">
                    <ReactMarkdown>{diaryContent}</ReactMarkdown>
                  </div>
                </div>
              </details>
            )}

            {/* ---- 分析中 ---- */}
            {analyzing && (
              <div className="px-5 sm:px-8 pb-8 sm:pb-10">
                <div className="border-t border-dashed border-line pt-8 sm:pt-10">
                  <div className="text-center">
                    <div className="w-10 h-10 border-2 border-cinnabar border-t-transparent rounded-full animate-spin mx-auto mb-4" />
                    <p className="text-ink-light font-medium text-sm">AI 正在认真阅读你的日记...</p>
                    <p className="text-xs text-ink-faint mt-1">这可能需要几秒钟</p>
                  </div>
                </div>
              </div>
            )}

            {/* ---- AI 分析失败：仅分析区内联提示，不遮挡日记原文 ---- */}
            {analysisError && !analyzing && (
              <div className="px-5 sm:px-8 pb-5 sm:pb-6">
                <div className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2">
                  <p className="flex-1 text-[12px] sm:text-[13px] text-red-600 leading-relaxed break-words">
                    {analysisError.message}
                  </p>
                  {needsApiSettings(analysisError.code) && (
                    <button
                      onClick={onOpenSettings}
                      className="shrink-0 self-start sm:self-auto px-3 py-1.5 border border-red-200 text-red-600 rounded-lg text-xs font-medium hover:bg-red-100 transition-colors"
                    >
                      去设置
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* ---- 尚未配置 AI 服务 ---- */}
            {notAnalyzed && !analyzing && !aiReady && (
              <div className="px-5 sm:px-8 pb-8 sm:pb-10">
                <div className="border-t border-dashed border-line pt-8 sm:pt-10">
                  <div className="text-center">
                    <div className="text-4xl sm:text-5xl mb-4">🔑</div>
                    <p className="text-ink font-medium mb-2">还没有配置 AI 服务</p>
                    <p className="text-sm text-ink-faint mb-5 leading-relaxed">
                      在设置中填写任意 OpenAI 兼容厂商的 Base URL、模型与 API Key，<br className="hidden sm:inline" />就可以让 AI 陪伴者阅读这篇日记了
                    </p>
                    <button
                      onClick={onOpenSettings}
                      className="px-6 sm:px-8 py-2.5 sm:py-3 bg-cinnabar text-[#f7efe2] rounded-xl text-sm font-semibold hover:bg-cinnabar-deep transition-all shadow-md hover:shadow-lg active:scale-95"
                    >
                      去设置
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* ---- 未分析 ---- */}
            {notAnalyzed && !analyzing && aiReady && (
              <div className="px-5 sm:px-8 pb-8 sm:pb-10">
                <div className="border-t border-dashed border-line pt-8 sm:pt-10">
                  <div className="text-center">
                    <div className="text-4xl sm:text-5xl mb-4">🔍</div>
                    <p className="text-ink font-medium mb-2">这篇日记还没有 AI 分析</p>
                    <p className="text-sm text-ink-faint mb-5 leading-relaxed">
                      让 AI 陪伴者阅读你的日记，提炼关键词语、挖掘深层线索，<br className="hidden sm:inline" />并送上温暖的回应与陪伴
                    </p>
                    <button
                      onClick={handleStartAnalysis}
                      className="px-6 sm:px-8 py-2.5 sm:py-3 bg-cinnabar text-[#f7efe2] rounded-xl text-sm font-semibold hover:bg-cinnabar-deep transition-all shadow-md hover:shadow-lg active:scale-95"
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
                          className="px-3 sm:px-4 py-1.5 sm:py-2 bg-cinnabar-soft text-cinnabar-deep rounded-full text-xs sm:text-sm font-medium tracking-wide"
                        >
                          {kw}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="mx-5 sm:mx-8 border-t border-dashed border-line" />

                {/* 洞察 */}
                <div className="px-5 sm:px-8 py-4 sm:py-6 animate-fade-up animate-fade-up-2">
                  <h3 className="flex items-center gap-2 text-[10px] sm:text-xs font-semibold text-ink-faint uppercase tracking-widest mb-3 sm:mb-4">
                    <span className="w-1 h-3 sm:h-4 rounded-full bg-gold inline-block" />
                    洞察
                  </h3>
                  <div className="text-[13px] sm:text-sm text-ink-light leading-relaxed whitespace-pre-wrap font-diary">
                    {analysis.clues}
                  </div>
                </div>

                <div className="mx-5 sm:mx-8 border-t border-dashed border-line" />

                {/* 建议与安慰 */}
                <div className="px-5 sm:px-8 py-4 sm:py-6 animate-fade-up animate-fade-up-3">
                  <h3 className="flex items-center gap-2 text-[10px] sm:text-xs font-semibold text-ink-faint uppercase tracking-widest mb-3 sm:mb-4">
                    <span className="w-1 h-3 sm:h-4 rounded-full bg-cinnabar inline-block" />
                    建议与安慰
                  </h3>
                  <div className="text-[13px] sm:text-sm text-ink-light leading-relaxed whitespace-pre-wrap font-diary">
                    {analysis.advice}
                  </div>
                </div>

                {/* 名言 */}
                {analysis.quote && (
                  <>
                    <div className="mx-5 sm:mx-8 border-t border-dashed border-line" />
                    <div className="px-5 sm:px-8 py-4 sm:py-6 animate-fade-up animate-fade-up-4">
                      <div className="relative bg-gold-soft rounded-xl sm:rounded-2xl p-4 sm:p-6 border border-line">
                        <span className="absolute -top-2 sm:-top-3 -left-1 sm:-left-1 text-4xl sm:text-5xl text-gold select-none leading-none">
                          &ldquo;
                        </span>
                        <blockquote className="relative text-[13px] sm:text-base text-ink-light italic leading-relaxed font-diary pt-1 sm:pt-2 pl-1 sm:pl-2">
                          {analysis.quote}
                        </blockquote>
                        {analysis.quote_author && (
                          <p className="text-right text-[11px] sm:text-xs text-ink-faint mt-2 sm:mt-3 font-medium tracking-wide pr-0 sm:pr-1">
                            —— {analysis.quote_author}
                          </p>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </>
            )}
          </article>
        )}

        {/* ---- 重新分析 ---- */}
        {analysis && (
          <div className="text-center pb-2 sm:pb-4">
            <button
              onClick={handleStartAnalysis}
              disabled={analyzing}
              className="text-xs text-ink-faint hover:text-cinnabar transition-colors underline underline-offset-4"
            >
              重新分析
            </button>
            <span className="mx-2 text-ink-faint">·</span>
            <button onClick={() => void handleExtractMemories()} disabled={extracting || !aiReady}
              className="text-xs text-ink-faint hover:text-cinnabar underline underline-offset-4 disabled:opacity-40">
              {extracting ? '正在提取记忆…' : '提取记忆'}
            </button>
            {extractMessage && <p role="status" className="text-xs text-ink-faint mt-2">{extractMessage}</p>}
          </div>
        )}

        {/* ---- 日期修改弹窗 ---- */}
        {editingDate && (
          <div className="fixed inset-0 bg-ink/20 backdrop-blur-sm flex items-center justify-center z-50 p-4" onClick={() => setEditingDate(false)}>
            <div className="bg-card rounded-2xl shadow-xl border border-line w-full max-w-sm p-6 animate-fade-up" onClick={(e) => e.stopPropagation()}>
              <h3 className="text-base font-bold text-ink mb-4">修改日期</h3>
              <input
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="w-full px-4 py-2.5 bg-card border border-line rounded-xl text-sm text-ink outline-none focus:border-cinnabar transition-colors mb-4"
              />
              <div className="flex gap-3 justify-end">
                <button
                  onClick={() => setEditingDate(false)}
                  className="px-4 py-2 text-sm text-ink-faint hover:text-ink-light rounded-xl transition-colors"
                >
                  取消
                </button>
                <button
                  onClick={handleSaveDate}
                  disabled={dateSaving || !newDate}
                  className="px-5 py-2 bg-cinnabar text-[#f7efe2] rounded-xl text-sm font-semibold hover:bg-cinnabar-deep disabled:opacity-40 transition-all"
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
