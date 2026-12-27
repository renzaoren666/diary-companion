import { useState, useCallback, useRef, useEffect } from 'react';
import Sidebar from './components/Sidebar';
import DiaryEditor from './components/DiaryEditor';
import ReportView from './components/ReportView';
import ChatPanel from './components/ChatPanel';
import SettingsModal from './components/SettingsModal';
import MemoryModal from './components/MemoryModal';
import BatchAnalysisModal from './components/BatchAnalysisModal';
import UploadModal from './components/UploadModal';
import EnvelopeOverlay from './components/EnvelopeOverlay';
import { api } from './api/client';

type View = 'empty' | 'editor' | 'report';

/** 书信展开动画总时长（与 index.css 时间线一致） */
const REVEAL_MS = 2300;

/** 浮动聊天框四周最小边距（px） */
const CLAMP_MARGIN = 12;

/** 最小化悬浮球尺寸（px） */
const BALL_SIZE = 48;

/**
 * 将坐标限制在可视区内，并保证聊天框至少留 CLAMP_MARGIN 宽度可见。
 * 当聊天框尺寸大于可视区（如移动端窄屏）时，允许坐标适当越界，
 * 确保至少有一边仍停留在屏幕内（标题栏始终可被拖回）。
 */
function clampViewport(v: number, size: number, viewport: number) {
  const min = Math.min(CLAMP_MARGIN, viewport - CLAMP_MARGIN - size);
  const max = Math.max(CLAMP_MARGIN, viewport - CLAMP_MARGIN - size);
  return Math.max(min, Math.min(max, v));
}

export default function App() {
  const [view, setView] = useState<View>('empty');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);
  const [analysisRevision, setAnalysisRevision] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);

  // ---- AI 服务状态（是否已配置 Key / 本地免 Key），保存设置后立即刷新 ----
  const [aiReady, setAiReady] = useState(false);
  const refreshAiStatus = useCallback(async () => {
    try {
      const s = await api.getSettings();
      setAiReady(Boolean(s.ai_ready));
    } catch {
      /* 后端未启动时保持现状，具体错误由分析/聊天操作提示 */
    }
  }, []);
  useEffect(() => {
    let active = true;
    api.getSettings().then((s) => {
      if (active) setAiReady(Boolean(s.ai_ready));
    }).catch(() => { /* 操作时会提示后端错误 */ });
    return () => { active = false; };
  }, []);
  const openSettings = useCallback(() => setSettingsOpen(true), []);

  // ---- 书信展开动画状态（可打断：切换日记时定时器重置 + keyed 重挂载） ----
  const [revealing, setRevealing] = useState(false);
  const [revealDate, setRevealDate] = useState<string | null>(null);
  const revealTimerRef = useRef<number | null>(null);

  const startReveal = useCallback((date?: string | null) => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    setRevealDate(date ?? null);
    setRevealing(true);
    if (revealTimerRef.current) window.clearTimeout(revealTimerRef.current);
    revealTimerRef.current = window.setTimeout(() => setRevealing(false), REVEAL_MS);
  }, []);

  // 卸载时清理定时器（幂等，StrictMode 安全）
  useEffect(() => () => {
    if (revealTimerRef.current) window.clearTimeout(revealTimerRef.current);
  }, []);

  const handleSelect = useCallback((id: number, date: string) => {
    setSelectedId(id);
    setView('report');
    setSidebarOpen(false);
    startReveal(date);
  }, [startReveal]);

  const handleNew = useCallback(() => {
    setSelectedId(null);
    setView('editor');
    setSidebarOpen(false);
  }, []);

  const handleDelete = useCallback((id: number) => {
    if (selectedId === id) {
      setSelectedId(null);
      setView('empty');
    }
    setRefreshKey((k) => k + 1);
  }, [selectedId]);

  const handleSaved = useCallback((id: number, date: string) => {
    setSelectedId(id);
    setView('report');
    setRefreshKey((k) => k + 1);
    startReveal(date);
  }, [startReveal]);

  const handleUploaded = useCallback((id: number) => {
    setSelectedId(id);
    setView('report');
    setRefreshKey((k) => k + 1);
    startReveal(null); // 上传结果无日期 → 信封回退文案
  }, [startReveal]);

  const handleBack = useCallback(() => {
    setSelectedId(null);
    setView('empty');
    if (window.innerWidth < 768) setSidebarOpen(false);
  }, []);

  // ---- 浮动对话框位置 & 大小 ----
  const [chatPos, setChatPos] = useState({ x: 0, y: 0 });
  const [chatSize, setChatSize] = useState({ width: 420, height: 420 });
  // 最小化悬浮球独立位置（null = 未拖拽过，跟随聊天框中心）
  const [chatBallPos, setChatBallPos] = useState<{ x: number; y: number } | null>(null);
  const [chatMinimized, setChatMinimized] = useState(true); // 默认折叠
  const initRef = useRef(false);

  // 首次进入 report 视图时，把对话框初始化到右下角（避开侧边栏）
  useEffect(() => {
    if (view === 'report' && selectedId) {
      if (!initRef.current) {
        // 侧边栏 w-64 = 16rem，随文字缩放（html font-size）同步，避免聊天框压住侧边栏
        const htmlFontSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
        const sidebarW = window.innerWidth >= 768 ? 16 * htmlFontSize : 0;
        const w = Math.min(420, window.innerWidth - sidebarW - 20);
        const h = Math.min(420, window.innerHeight - 80);
        setChatPos({ x: Math.max(sidebarW + 8, window.innerWidth - w - 12), y: window.innerHeight - h - 50 });
        setChatSize({ width: w, height: h });
        initRef.current = true;
      }
    } else {
      initRef.current = false;
    }
  }, [view, selectedId]);

  // 窗口尺寸变化（含移动端旋转、键盘弹出）时，把位置/大小校正回可视区
  useEffect(() => {
    const handleViewportChange = () => {
      setChatSize((s) => ({
        width: Math.min(s.width, window.innerWidth - 20),
        height: Math.min(s.height, window.innerHeight - 60),
      }));
      setChatPos((p) => ({
        x: clampViewport(p.x, Math.min(chatSize.width, window.innerWidth - 20), window.innerWidth),
        y: clampViewport(p.y, Math.min(chatSize.height, window.innerHeight - 60), window.innerHeight),
      }));
      // 悬浮球独立位置同样 clamp 到可视区
      setChatBallPos((p) => (p ? {
        x: Math.max(8, Math.min(window.innerWidth - BALL_SIZE - 8, p.x)),
        y: Math.max(8, Math.min(window.innerHeight - BALL_SIZE - 8, p.y)),
      } : p));
    };
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('orientationchange', handleViewportChange);
    return () => {
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('orientationchange', handleViewportChange);
    };
  }, [chatSize.width, chatSize.height]);

  return (
    <div className="flex h-screen bg-[var(--paper)] relative">
      {/* === 移动端遮罩 === */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/30 z-40 md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* === 侧边栏（桌面固定 + 移动抽屉） === */}
      <Sidebar
        selectedId={selectedId}
        onSelect={handleSelect}
        onNew={handleNew}
        onDelete={handleDelete}
        refreshKey={refreshKey}
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* ===== Top bar ===== */}
        <div className="h-12 bg-card/85 backdrop-blur-sm border-b border-line flex items-center justify-between px-3 md:px-5 gap-2 shrink-0">
          <button
            onClick={() => setSidebarOpen(true)}
            className="md:hidden w-8 h-8 flex items-center justify-center rounded-lg text-ink-light hover:bg-paper-warm transition-colors shrink-0"
            aria-label="打开菜单"
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>

          {view !== 'empty' && (
            <button
              onClick={handleBack}
              className="md:hidden text-xs text-ink-light hover:text-ink px-2 py-1 rounded-lg hover:bg-paper-warm transition-colors"
            >
              ← 返回
            </button>
          )}

          <div className="flex-1" />

          <button
            onClick={() => setUploadOpen(true)}
            className="text-xs tracking-widest text-ink-faint hover:text-cinnabar transition-colors px-3 py-1.5 rounded-lg hover:bg-paper-warm"
          >
            上传
          </button>

          <button
            onClick={() => setBatchOpen(true)}
            className="text-xs tracking-widest text-ink-faint hover:text-cinnabar transition-colors px-3 py-1.5 rounded-lg hover:bg-paper-warm"
          >
            补全分析
          </button>
          <button
            onClick={() => setMemoryOpen(true)}
            className="text-xs tracking-widest text-ink-faint hover:text-cinnabar transition-colors px-3 py-1.5 rounded-lg hover:bg-paper-warm"
          >
            全局记忆
          </button>
          <button
            onClick={() => setSettingsOpen(true)}
            className="text-xs tracking-widest text-ink-faint hover:text-cinnabar transition-colors px-3 py-1.5 rounded-lg hover:bg-paper-warm"
          >
            设置
          </button>
        </div>

        {/* ===== Main content ===== */}
        {view === 'empty' && (
          <div className="flex-1 flex items-center justify-center p-4">
            <div className="text-center animate-fade-up">
              <span className="seal w-16 h-16 text-3xl mx-auto mb-6">记</span>
              <h2 className="font-brush text-3xl text-ink mb-4 tracking-wide">日记陪伴</h2>
              <div className="flex items-center justify-center gap-3 mb-4">
                <span className="h-px w-10 bg-line-strong" />
                <span className="w-1 h-1 rotate-45 bg-cinnabar inline-block" />
                <span className="h-px w-10 bg-line-strong" />
              </div>
              <p className="text-ink-light text-sm tracking-wider">
                <span className="hidden sm:inline">在左侧选择一篇日记，或新建一篇开始</span>
                <span className="sm:hidden">点击左上角菜单，选择或新建日记</span>
              </p>
              <p className="text-ink-faint text-xs mt-2.5 tracking-[0.2em]">你的 AI 陪伴者随时准备好倾听</p>
            </div>
          </div>
        )}

        {view === 'editor' && <DiaryEditor onSaved={handleSaved} />}

        {view === 'report' && selectedId && (
          <div
            key={`${selectedId}-${analysisRevision}`}
            className={`flex-1 min-h-0 flex flex-col ${revealing ? 'letter-rise' : ''}`}
          >
            <ReportView diaryId={selectedId} aiReady={aiReady} onOpenSettings={openSettings} />
          </div>
        )}

        <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} onSaved={refreshAiStatus} />
        {memoryOpen && <MemoryModal open onClose={() => setMemoryOpen(false)} />}
        {batchOpen && <BatchAnalysisModal
          aiReady={aiReady}
          onClose={() => setBatchOpen(false)}
          onChanged={() => setAnalysisRevision((n) => n + 1)}
          onSettings={() => { setBatchOpen(false); setSettingsOpen(true); }}
        />}
        <UploadModal open={uploadOpen} onClose={() => setUploadOpen(false)} onUploaded={handleUploaded} />
      </div>

      {/* ===== 书信展开动画层（z-30：内容之上、弹窗/聊天之下，不拦截交互） ===== */}
      {revealing && <EnvelopeOverlay date={revealDate} />}

      {/* ===== 浮动 AI 对话框 ===== */}
      {view === 'report' && selectedId && (
        <FloatingChatWindow
          diaryId={selectedId}
          aiReady={aiReady}
          onOpenSettings={openSettings}
          position={chatPos}
          size={chatSize}
          minimized={chatMinimized}
          ballPos={chatBallPos}
          onBallPosChange={setChatBallPos}
          onPositionChange={setChatPos}
          onSizeChange={setChatSize}
          onMinimizeToggle={() => setChatMinimized(!chatMinimized)}
        />
      )}
    </div>
  );
}

// ---- 浮动对话窗口组件 ----

interface FloatingChatProps {
  diaryId: number;
  aiReady: boolean;
  onOpenSettings: () => void;
  position: { x: number; y: number };
  size: { width: number; height: number };
  minimized: boolean;
  ballPos: { x: number; y: number } | null;
  onBallPosChange: (pos: { x: number; y: number }) => void;
  onPositionChange: (pos: { x: number; y: number }) => void;
  onSizeChange: (size: { width: number; height: number }) => void;
  onMinimizeToggle: () => void;
}

function FloatingChatWindow({
  diaryId, aiReady, onOpenSettings, position, size, minimized, ballPos, onBallPosChange, onPositionChange, onSizeChange, onMinimizeToggle,
}: FloatingChatProps) {
  const dragRef = useRef<{ startX: number; startY: number; posX: number; posY: number } | null>(null);
  const resizeRef = useRef<{ startX: number; startY: number; startW: number; startH: number } | null>(null);
  const posRef = useRef(position);
  const sizeRef = useRef(size);
  // 悬浮球拖拽状态（独立位置，增量式）
  const ballDragRef = useRef<{ pointerId: number; startX: number; startY: number; startLeft: number; startTop: number; moved: boolean } | null>(null);
  const suppressClickRef = useRef(false);

  // 保持 ref 同步
  useEffect(() => { posRef.current = position; }, [position]);
  useEffect(() => { sizeRef.current = size; }, [size]);

  // ---- 拖拽移动 ----
  const onHeaderMouseDown = (e: React.MouseEvent | React.TouchEvent) => {
    // 命中标题栏内按钮（如最小化）时直接跳过，避免 preventDefault 吞掉点击
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    dragRef.current = { startX: clientX, startY: clientY, posX: posRef.current.x, posY: posRef.current.y };

    const onMove = (ev: MouseEvent | TouchEvent) => {
      const cx = 'touches' in ev ? ev.touches[0].clientX : ev.clientX;
      const cy = 'touches' in ev ? ev.touches[0].clientY : ev.clientY;
      if (!dragRef.current) return;
      const dx = cx - dragRef.current.startX;
      const dy = cy - dragRef.current.startY;
      // 基于聊天框实际尺寸 clamp，保证缩小/放大后都能在可视区内拖动
      const newX = clampViewport(dragRef.current.posX + dx, sizeRef.current.width, window.innerWidth);
      const newY = clampViewport(dragRef.current.posY + dy, sizeRef.current.height, window.innerHeight);
      onPositionChange({ x: newX, y: newY });
    };
    const onUp = () => {
      dragRef.current = null;
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onUp);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onUp);
  };

  // ---- 右下角拖拽调整大小 ----
  const onResizeMouseDown = (e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const clientX = 'touches' in e ? e.touches[0].clientX : e.clientX;
    const clientY = 'touches' in e ? e.touches[0].clientY : e.clientY;
    resizeRef.current = { startX: clientX, startY: clientY, startW: sizeRef.current.width, startH: sizeRef.current.height };

    const onMove = (ev: MouseEvent | TouchEvent) => {
      const cx = 'touches' in ev ? ev.touches[0].clientX : ev.clientX;
      const cy = 'touches' in ev ? ev.touches[0].clientY : ev.clientY;
      if (!resizeRef.current) return;
      const dw = cx - resizeRef.current.startX;
      const dh = cy - resizeRef.current.startY;
      const newW = Math.max(300, Math.min(window.innerWidth - 20, resizeRef.current.startW + dw));
      const newH = Math.max(200, Math.min(window.innerHeight - 60, resizeRef.current.startH + dh));
      // 立即同步 ref，保证后续拖拽/二次缩放使用最新尺寸
      sizeRef.current = { width: newW, height: newH };
      onSizeChange({ width: newW, height: newH });
      // 同步将左上角限制在可视区内，避免放大后右下角越界
      const p = posRef.current;
      onPositionChange({
        x: clampViewport(p.x, newW, window.innerWidth),
        y: clampViewport(p.y, newH, window.innerHeight),
      });
    };
    const onUp = () => {
      resizeRef.current = null;
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onUp);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    document.addEventListener('touchmove', onMove, { passive: false });
    document.addEventListener('touchend', onUp);
  };

  // ---- 最小化悬浮球 ----
  // 悬浮球当前位置：优先独立位置（ballPos），否则派生自聊天框中心并 clamp
  const ballLeft = ballPos
    ? ballPos.x
    : Math.max(8, Math.min(window.innerWidth - BALL_SIZE - 8, position.x + size.width / 2 - BALL_SIZE / 2));
  const ballTop = ballPos
    ? ballPos.y
    : Math.max(8, Math.min(window.innerHeight - BALL_SIZE - 8, position.y + size.height / 2 - BALL_SIZE / 2));

  // 拖拽悬浮球：增量式移动独立位置，并区分"点击展开"与"拖拽移动"
  const onBallPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    // 捕获指针：悬浮球移动后指针离开元素，事件仍持续派发给按钮
    e.currentTarget.setPointerCapture?.(e.pointerId);
    ballDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startLeft: ballLeft,
      startTop: ballTop,
      moved: false,
    };
  };

  const onBallPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = ballDragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    // 超过 4px 判定为拖拽而非点击
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) d.moved = true;
    if (!d.moved) return;
    // 增量式移动 + 悬浮球自身 clamp 到可视区
    onBallPosChange({
      x: Math.max(8, Math.min(window.innerWidth - BALL_SIZE - 8, d.startLeft + dx)),
      y: Math.max(8, Math.min(window.innerHeight - BALL_SIZE - 8, d.startTop + dy)),
    });
  };

  const onBallPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = ballDragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    if (d.moved) suppressClickRef.current = true;
    ballDragRef.current = null;
  };

  // 点击悬浮球 → 展开聊天框（若刚拖拽过则忽略本次点击）
  const handleBallClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    // 展开时聊天框以悬浮球中心为基准，并 clamp 到可视区
    const s = sizeRef.current;
    const centerX = ballLeft + BALL_SIZE / 2;
    const centerY = ballTop + BALL_SIZE / 2;
    onPositionChange({
      x: clampViewport(centerX - s.width / 2, s.width, window.innerWidth),
      y: clampViewport(centerY - s.height / 2, s.height, window.innerHeight),
    });
    onMinimizeToggle();
  };

  return (
    <>
      {/* 最小化时的浮动按钮（可拖拽） */}
      {minimized && (
        <button
          onClick={handleBallClick}
          onPointerDown={onBallPointerDown}
          onPointerMove={onBallPointerMove}
          onPointerUp={onBallPointerUp}
          className="fixed z-50 w-12 h-12 rounded-full bg-cinnabar text-[#f7efe2] shadow-lg hover:bg-cinnabar-deep hover:shadow-xl transition-colors flex items-center justify-center animate-fade-up cursor-grab active:cursor-grabbing touch-none select-none"
          style={{ left: ballLeft, top: ballTop }}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
        </button>
      )}

      {/* 对话框主体 */}
      {!minimized && (
        <div
          className="fixed z-50 flex flex-col bg-card rounded-xl shadow-2xl border border-line overflow-hidden animate-fade-up"
          style={{ left: position.x, top: position.y, width: size.width, height: size.height }}
        >
          {/* 标题栏 — 可拖拽（touch-none 禁止触摸滚动，避免影响拖拽与按钮点击） */}
          <div
            className="flex items-center gap-2 px-4 py-2.5 bg-gradient-to-r from-cinnabar-soft to-gold-soft border-b border-line cursor-move select-none shrink-0 touch-none"
            onMouseDown={onHeaderMouseDown}
            onTouchStart={onHeaderMouseDown}
          >
            <span className="seal w-4 h-4 text-[10px] rounded-[3px] shrink-0">伴</span>
            <span className="text-xs font-semibold tracking-widest text-cinnabar flex-1">AI 陪伴者</span>
            {/* 最小化按钮 */}
            <button
              onClick={(e) => { e.stopPropagation(); onMinimizeToggle(); }}
              className="shrink-0 w-6 h-6 flex items-center justify-center rounded-md text-ink-faint hover:text-ink hover:bg-white/60 transition-colors text-sm leading-none"
              title="最小化"
            >
              _
            </button>
          </div>

          {/* 聊天内容 */}
          <div className="flex-1 min-h-0">
            <ChatPanel diaryId={diaryId} floating aiReady={aiReady} onOpenSettings={onOpenSettings} />
          </div>

          {/* 右下角拖拽调整大小手柄 */}
          <div
            className="absolute right-0 bottom-0 w-5 h-5 cursor-nwse-resize group"
            onMouseDown={onResizeMouseDown}
            onTouchStart={onResizeMouseDown}
          >
            <svg className="w-3 h-3 absolute right-0.5 bottom-0.5 text-line-strong group-hover:text-cinnabar transition-colors" viewBox="0 0 12 12" fill="currentColor">
              <path d="M10 2v8H2V2h8zm-1 1H3v6h6V3z" opacity="0.3" />
              <path d="M12 0v12H0L12 0z" />
            </svg>
          </div>
        </div>
      )}
    </>
  );
}
