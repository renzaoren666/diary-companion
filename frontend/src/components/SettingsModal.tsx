import { useState, useEffect } from 'react';
import type { AppSettings } from '../types';
import { api } from '../api/client';

interface Props {
  open: boolean;
  onClose: () => void;
}

const FONT_SCALE_KEY = 'diary-font-scale';
const UI_SCALE_KEY = 'diary-ui-scale';

/** 将 px 基准值转为倍率存储（基准 16px） */
function toScale(px: number) {
  return Math.round((px / 16) * 100) / 100;
}
function toPx(scale: number) {
  return Math.round(scale * 16);
}

function readScale(key: string, fallback: number): number {
  try {
    const v = localStorage.getItem(key);
    if (v === null) return fallback;
    const n = parseFloat(v);
    return isNaN(n) ? fallback : n;
  } catch {
    return fallback;
  }
}

function writeScale(key: string, value: number) {
  try {
    localStorage.setItem(key, String(value));
  } catch { /* quota exceeded — silently ignore */ }
}

function applyScaleToDOM(property: string, value: number) {
  document.documentElement.style.setProperty(property, String(value));
}

export default function SettingsModal({ open, onClose }: Props) {
  const [settings, setSettings] = useState<AppSettings>({});
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');

  const [fontScale, setFontScale] = useState(() => readScale(FONT_SCALE_KEY, 1));
  const [uiScale, setUiScale] = useState(() => readScale(UI_SCALE_KEY, 1));

  useEffect(() => {
    if (open) {
      api.getSettings().then((s) => {
        setSettings(s);
        setApiKey('');
        setMsg('');
      });
    }
  }, [open]);

  const handleFontScaleChange = (value: number) => {
    setFontScale(value);
    writeScale(FONT_SCALE_KEY, value);
    applyScaleToDOM('--font-scale', value);
  };

  const handleUiScaleChange = (value: number) => {
    setUiScale(value);
    writeScale(UI_SCALE_KEY, value);
    applyScaleToDOM('--ui-scale', value);
  };

  const handleSave = async () => {
    if (!apiKey.trim()) return;
    setSaving(true);
    try {
      await api.updateSettings({ deepseek_api_key: apiKey.trim() });
      setMsg('API Key 已保存');
      setApiKey('');
      setSettings({ ...settings, has_api_key: true });
    } catch (e) {
      setMsg(`保存失败：${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  // ---- 日记存储文件夹 ----
  const [mdDirInput, setMdDirInput] = useState('');
  const [savingDir, setSavingDir] = useState(false);
  const [dirMsg, setDirMsg] = useState('');

  const handleSaveDir = async () => {
    if (!mdDirInput.trim()) return;
    setSavingDir(true);
    setDirMsg('');
    try {
      const path = mdDirInput.trim();
      await api.updateSettings({ md_storage_dir: path });
      const updated = await api.getSettings();
      setSettings(updated);
      setDirMsg('日记文件夹已更新');
    } catch (e) {
      setDirMsg(`保存失败：${(e as Error).message}`);
    } finally {
      setSavingDir(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 bg-black/20 backdrop-blur-sm flex items-center justify-center z-50 p-3"
      onClick={onClose}
    >
      <div
        className="bg-card rounded-2xl shadow-xl border border-line w-full max-w-md max-h-[calc(100vh-2rem)] overflow-y-auto p-5 sm:p-8 animate-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-5 sm:mb-6">
          <h3 className="text-base sm:text-lg font-bold text-ink">⚙️ 设置</h3>
          <button
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-lg text-ink-faint hover:text-ink hover:bg-paper-warm transition-colors"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        {/* ---- 显示设置 ---- */}
        <div className="mb-5 sm:mb-6">
          <label className="block text-[11px] sm:text-xs font-semibold text-ink-faint uppercase tracking-wider mb-3">
            🎨 显示设置
          </label>

          {/* 文字大小 */}
          <div className="mb-4">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[12px] sm:text-[13px] text-ink-light">文字大小</span>
              <span className="text-[11px] sm:text-xs text-ink-faint tabular-nums">
                {toPx(fontScale)}px
              </span>
            </div>
            <input
              type="range"
              min={toScale(13)}
              max={toScale(22)}
              step={toScale(0.5)}
              value={fontScale}
              onChange={(e) => handleFontScaleChange(parseFloat(e.target.value))}
              className="w-full h-1.5 bg-line rounded-full appearance-none cursor-pointer accent-cinnabar
                [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-cinnabar [&::-webkit-slider-thumb]:shadow-sm [&::-webkit-slider-thumb]:cursor-pointer
                [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-cinnabar [&::-moz-range-thumb]:border-none [&::-moz-range-thumb]:shadow-sm [&::-moz-range-thumb]:cursor-pointer"
            />
            <div className="flex justify-between mt-1">
              <span className="text-[10px] text-ink-faint">小</span>
              <span className="text-[10px] text-ink-faint">标准</span>
              <span className="text-[10px] text-ink-faint">大</span>
            </div>
          </div>

          {/* 界面缩放 */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[12px] sm:text-[13px] text-ink-light">界面缩放</span>
              <span className="text-[11px] sm:text-xs text-ink-faint tabular-nums">
                {Math.round(uiScale * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.8}
              max={1.3}
              step={0.05}
              value={uiScale}
              onChange={(e) => handleUiScaleChange(parseFloat(e.target.value))}
              className="w-full h-1.5 bg-line rounded-full appearance-none cursor-pointer accent-cinnabar
                [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-cinnabar [&::-webkit-slider-thumb]:shadow-sm [&::-webkit-slider-thumb]:cursor-pointer
                [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-cinnabar [&::-moz-range-thumb]:border-none [&::-moz-range-thumb]:shadow-sm [&::-moz-range-thumb]:cursor-pointer"
            />
            <div className="flex justify-between mt-1">
              <span className="text-[10px] text-ink-faint">80%</span>
              <span className="text-[10px] text-ink-faint">100%</span>
              <span className="text-[10px] text-ink-faint">130%</span>
            </div>
          </div>
        </div>

        {/* ---- API 设置 ---- */}
        <div className="border-t border-line pt-5 sm:pt-6 mb-5 sm:mb-6">
          <label className="block text-[11px] sm:text-xs font-semibold text-ink-faint uppercase tracking-wider mb-3">
            🔑 API 设置
          </label>

        <label className="block text-[11px] sm:text-xs font-semibold text-ink-faint uppercase tracking-wider mb-1.5">
          LLM 提供商
        </label>
        <div className="w-full px-3 sm:px-4 py-2 sm:py-2.5 border border-line rounded-xl text-[13px] sm:text-sm text-ink-light bg-paper-warm mb-4 sm:mb-5 select-none">
          DeepSeek
        </div>

        <label className="block text-[11px] sm:text-xs font-semibold text-ink-faint uppercase tracking-wider mb-1.5">
          模型
        </label>
        <div className="w-full px-3 sm:px-4 py-2 sm:py-2.5 border border-line rounded-xl text-[13px] sm:text-sm text-ink-light bg-paper-warm mb-4 sm:mb-5 select-none">
          {settings.deepseek_model || 'deepseek-v4-pro'}
        </div>

        <label className="flex items-center gap-2 text-[11px] sm:text-xs font-semibold text-ink-faint uppercase tracking-wider mb-1.5">
          DeepSeek API Key
          {settings.has_api_key && (
            <span className="inline-flex items-center gap-1 text-bamboo text-[10px] normal-case tracking-normal font-medium">
              <span className="w-1.5 h-1.5 rounded-full bg-bamboo" />
              已配置
            </span>
          )}
        </label>
        <input
          type="password"
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          placeholder={settings.has_api_key ? '已配置，输入新 Key 覆盖' : 'sk-...'}
          className="w-full px-3 sm:px-4 py-2 sm:py-2.5 bg-card border border-line rounded-xl text-[13px] sm:text-sm text-ink-light outline-none focus:border-cinnabar focus:ring-2 focus:ring-cinnabar-soft transition-all mb-5 sm:mb-6 placeholder:text-ink-faint"
        />

        {msg && (
          <p
            className={`text-xs mb-4 sm:mb-5 px-3 py-2 rounded-lg ${
              msg.includes('失败')
                ? 'text-red-500 bg-red-50'
                : 'text-green-600 bg-green-50'
            }`}
          >
            {msg}
          </p>
        )}
        </div>{/* ---- /API 设置 ---- */}

        {/* ---- 日记存储 ---- */}
        <div className="border-t border-line pt-5 sm:pt-6 mb-5 sm:mb-6">
          <label className="block text-[11px] sm:text-xs font-semibold text-ink-faint uppercase tracking-wider mb-3">
            📂 日记存储
          </label>

          <label className="block text-[11px] sm:text-xs font-semibold text-ink-faint uppercase tracking-wider mb-1.5">
            日记文件夹路径
          </label>
          <div className="w-full px-3 sm:px-4 py-2 sm:py-2.5 border border-line rounded-xl text-[12px] sm:text-[13px] text-ink-light bg-paper-warm mb-2 select-none break-all leading-relaxed">
            {settings.md_storage_dir || '默认：项目根目录 /diaries'}
          </div>

          <input
            type="text"
            value={mdDirInput}
            onChange={(e) => setMdDirInput(e.target.value)}
            placeholder="例如 D:\我的日记  （留空则不修改）"
            className="w-full px-3 sm:px-4 py-2 sm:py-2.5 bg-card border border-line rounded-xl text-[13px] sm:text-sm text-ink-light outline-none focus:border-cinnabar focus:ring-2 focus:ring-cinnabar-soft transition-all mb-2 placeholder:text-ink-faint"
          />

          <p className="text-[11px] text-ink-faint leading-relaxed mb-3">
            导入/新建的 .md 日记文件会自动保存到该文件夹中，方便同步软件直接挂载
          </p>

          {dirMsg && (
            <p
              className={`text-xs mb-3 px-3 py-2 rounded-lg ${
                dirMsg.includes('失败')
                  ? 'text-red-500 bg-red-50'
                  : 'text-green-600 bg-green-50'
              }`}
            >
              {dirMsg}
            </p>
          )}

          <button
            onClick={handleSaveDir}
            disabled={savingDir || !mdDirInput.trim()}
            className="px-5 py-2.5 bg-cinnabar text-[#f7efe2] rounded-xl text-[13px] sm:text-sm font-semibold hover:bg-cinnabar-deep disabled:opacity-30 disabled:cursor-not-allowed transition-all active:scale-95 shadow-sm"
          >
            {savingDir ? '保存中...' : '保存文件夹'}
          </button>
        </div>

        <div className="flex gap-3 justify-end">
          <button
            onClick={onClose}
            className="px-4 sm:px-5 py-2.5 text-[13px] sm:text-sm text-ink-faint hover:text-ink hover:bg-paper-warm rounded-xl transition-colors"
          >
            关闭
          </button>
          <button
            onClick={handleSave}
            disabled={saving || !apiKey.trim()}
            className="px-5 sm:px-6 py-2.5 bg-cinnabar text-[#f7efe2] rounded-xl text-[13px] sm:text-sm font-semibold hover:bg-cinnabar-deep disabled:opacity-30 disabled:cursor-not-allowed transition-all active:scale-95 shadow-sm"
          >
            {saving ? '保存中...' : '保存'}
          </button>
        </div>

        <p className="mt-5 sm:mt-6 text-[10px] sm:text-[11px] text-ink-faint text-center leading-relaxed">
          API Key 仅存储在你的本地设备上，不会上传到任何第三方服务器
        </p>
      </div>
    </div>
  );
}
