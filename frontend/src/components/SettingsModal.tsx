import { useState, useEffect } from 'react';
import type { AppSettings } from '../types';
import { api } from '../api/client';

interface Props {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

const FONT_SCALE_KEY = 'diary-font-scale';
const UI_SCALE_KEY = 'diary-ui-scale';

/** 常见 OpenAI 兼容厂商预设：仅用于快速填充 Base URL 与模型候选，全部可手动修改 */
interface ProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  models: string[];
}

const PROVIDER_PRESETS: ProviderPreset[] = [
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', models: ['deepseek-v4-pro', 'deepseek-chat', 'deepseek-reasoner'] },
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1'] },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', models: ['openai/gpt-4o', 'anthropic/claude-3.5-sonnet', 'deepseek/deepseek-chat'] },
  { id: 'siliconflow', label: '硅基流动 SiliconFlow', baseUrl: 'https://api.siliconflow.cn/v1', models: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen2.5-7B-Instruct'] },
  { id: 'moonshot', label: 'Moonshot（Kimi）', baseUrl: 'https://api.moonshot.cn/v1', models: ['kimi-k2-0711-preview', 'moonshot-v1-8k'] },
  { id: 'dashscope', label: '通义千问（DashScope 兼容模式）', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', models: ['qwen-plus', 'qwen-turbo', 'qwen-max'] },
  { id: 'zhipu', label: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', models: ['glm-4-plus', 'glm-4-flash'] },
  { id: 'ollama', label: 'Ollama（本机，免 Key）', baseUrl: 'http://localhost:11434/v1', models: ['qwen2.5:7b', 'llama3.1:8b'] },
  { id: 'lmstudio', label: 'LM Studio（本机，免 Key）', baseUrl: 'http://localhost:1234/v1', models: ['local-model'] },
  { id: 'custom', label: '自定义（任意 OpenAI 兼容接口）', baseUrl: '', models: [] },
];

function normalizeUrl(url: string): string {
  return (url || '').trim().replace(/\/+$/, '');
}

function detectPreset(baseUrl: string): string {
  const found = PROVIDER_PRESETS.find((p) => p.baseUrl && normalizeUrl(p.baseUrl) === normalizeUrl(baseUrl));
  return found ? found.id : 'custom';
}

type Notice = { type: 'ok' | 'err' | 'info'; text: string } | null;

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

export default function SettingsModal({ open, onClose, onSaved }: Props) {
  const [settings, setSettings] = useState<AppSettings>({});
  const [apiKey, setApiKey] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [presetId, setPresetId] = useState('deepseek');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [msg, setMsg] = useState<Notice>(null);

  const [fontScale, setFontScale] = useState(() => readScale(FONT_SCALE_KEY, 1));
  const [uiScale, setUiScale] = useState(() => readScale(UI_SCALE_KEY, 1));

  useEffect(() => {
    if (open) {
      api.getSettings().then((s) => {
        setSettings(s);
        setApiKey('');
        const loadedBase = s.base_url || s.deepseek_base_url || 'https://api.deepseek.com';
        setBaseUrl(loadedBase);
        setModel(s.model || s.deepseek_model || '');
        setPresetId(detectPreset(loadedBase));
        setMsg(null);
      }).catch((e) => setMsg({ type: 'err', text: `读取设置失败：${(e as Error).message}` }));
    }
  }, [open]);

  const activePreset = PROVIDER_PRESETS.find((p) => p.id === presetId) || PROVIDER_PRESETS[PROVIDER_PRESETS.length - 1];

  const handlePresetChange = (id: string) => {
    setPresetId(id);
    setMsg(null);
    const preset = PROVIDER_PRESETS.find((p) => p.id === id);
    if (preset && preset.id !== 'custom') {
      setBaseUrl(preset.baseUrl);
      setModel(preset.models[0] || '');
    }
  };

  const handleBaseUrlChange = (value: string) => {
    setBaseUrl(value);
    setPresetId(detectPreset(value));
    setMsg(null);
  };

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

  /** 保存 API 接入配置（Base URL / 模型 / 可选的新 Key），返回是否成功 */
  const saveApiSettings = async (silent = false): Promise<boolean> => {
    const url = baseUrl.trim();
    const mdl = model.trim();
    if (!url) {
      setMsg({ type: 'err', text: '请填写 Base URL' });
      return false;
    }
    if (!/^https?:\/\//i.test(url)) {
      setMsg({ type: 'err', text: 'Base URL 需以 http:// 或 https:// 开头' });
      return false;
    }
    if (!mdl) {
      setMsg({ type: 'err', text: '请填写模型名称' });
      return false;
    }
    setSaving(true);
    try {
      const payload: {
        deepseek_api_key?: string;
        deepseek_base_url: string;
        deepseek_model: string;
      } = { deepseek_base_url: url, deepseek_model: mdl };
      if (apiKey.trim()) payload.deepseek_api_key = apiKey.trim();
      await api.updateSettings(payload);
      const updated = await api.getSettings();
      setSettings(updated);
      setApiKey('');
      const savedBase = updated.base_url || updated.deepseek_base_url || url;
      const savedModel = updated.model || updated.deepseek_model || mdl;
      setBaseUrl(savedBase);
      setModel(savedModel);
      setPresetId(detectPreset(savedBase));
      if (!silent) setMsg({ type: 'ok', text: 'API 设置已保存' });
      onSaved?.();
      return true;
    } catch (e) {
      setMsg({ type: 'err', text: `保存失败：${(e as Error).message}` });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async () => {
    await saveApiSettings(false);
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setMsg(null);
    try {
      // 先保存再测试，确保测的就是保存后实际生效的配置
      const saved = await saveApiSettings(true);
      if (!saved) return;
      setMsg({ type: 'info', text: '正在测试连接...' });
      const result = await api.testConnection();
      const extra = result.reply ? `，模型回复：${result.reply}` : '';
      setMsg({ type: 'ok', text: `连接成功（${result.model || model}）${extra}` });
    } catch (e) {
      setMsg({ type: 'err', text: (e as Error).message });
    } finally {
      setTesting(false);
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
          <div className="flex items-center justify-between mb-3">
            <label className="block text-[11px] sm:text-xs font-semibold text-ink-faint uppercase tracking-wider">
              🔑 API 设置
            </label>
            {settings.has_api_key ? (
              <span className="inline-flex items-center gap-1 text-bamboo text-[10px] font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-bamboo" />
                已配置 Key
              </span>
            ) : settings.ai_ready ? (
              <span className="inline-flex items-center gap-1 text-bamboo text-[10px] font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-bamboo" />
                本地服务 · 免 Key
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-gold text-[10px] font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-gold" />
                尚未配置
              </span>
            )}
          </div>

          <label className="block text-[11px] sm:text-xs font-semibold text-ink-faint uppercase tracking-wider mb-1.5">
            厂商预设
          </label>
          <select
            value={presetId}
            onChange={(e) => handlePresetChange(e.target.value)}
            className="w-full px-3 sm:px-4 py-2 sm:py-2.5 bg-card border border-line rounded-xl text-[13px] sm:text-sm text-ink-light outline-none focus:border-cinnabar focus:ring-2 focus:ring-cinnabar-soft transition-all mb-3"
          >
            {PROVIDER_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>

          <label className="block text-[11px] sm:text-xs font-semibold text-ink-faint uppercase tracking-wider mb-1.5">
            Base URL
          </label>
          <input
            type="text"
            value={baseUrl}
            onChange={(e) => handleBaseUrlChange(e.target.value)}
            placeholder="https://api.example.com/v1"
            spellCheck={false}
            className="w-full px-3 sm:px-4 py-2 sm:py-2.5 bg-card border border-line rounded-xl text-[13px] sm:text-sm text-ink-light outline-none focus:border-cinnabar focus:ring-2 focus:ring-cinnabar-soft transition-all mb-3 placeholder:text-ink-faint"
          />

          <label className="block text-[11px] sm:text-xs font-semibold text-ink-faint uppercase tracking-wider mb-1.5">
            模型
          </label>
          <input
            type="text"
            value={model}
            onChange={(e) => { setModel(e.target.value); setMsg(null); }}
            list="diary-model-suggestions"
            placeholder="填写厂商文档中的模型名称，如 gpt-4o / qwen-plus"
            spellCheck={false}
            className="w-full px-3 sm:px-4 py-2 sm:py-2.5 bg-card border border-line rounded-xl text-[13px] sm:text-sm text-ink-light outline-none focus:border-cinnabar focus:ring-2 focus:ring-cinnabar-soft transition-all mb-3 placeholder:text-ink-faint"
          />
          <datalist id="diary-model-suggestions">
            {activePreset.models.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>

          <label className="flex items-center gap-2 text-[11px] sm:text-xs font-semibold text-ink-faint uppercase tracking-wider mb-1.5">
            API Key
          </label>
          <input
            type="password"
            value={apiKey}
            onChange={(e) => { setApiKey(e.target.value); setMsg(null); }}
            placeholder={
              settings.has_api_key
                ? '已配置，留空则保持不变；输入新 Key 可覆盖'
                : settings.key_required === false
                  ? '本机服务可留空'
                  : '填写该厂商的 API Key'
            }
            autoComplete="off"
            className="w-full px-3 sm:px-4 py-2 sm:py-2.5 bg-card border border-line rounded-xl text-[13px] sm:text-sm text-ink-light outline-none focus:border-cinnabar focus:ring-2 focus:ring-cinnabar-soft transition-all mb-2 placeholder:text-ink-faint"
          />

          <p className="text-[11px] text-ink-faint leading-relaxed mb-3">
            支持任何 OpenAI 兼容接口（Chat Completions）。Base URL 与模型名称均可手动修改；本机地址（localhost / 127.0.0.1）可留空 Key。
          </p>

          {msg && (
            <p
              className={`text-xs mb-3 px-3 py-2 rounded-lg break-words ${
                msg.type === 'err'
                  ? 'text-red-500 bg-red-50'
                  : msg.type === 'info'
                    ? 'text-ink-light bg-paper-warm'
                    : 'text-green-600 bg-green-50'
              }`}
            >
              {msg.text}
            </p>
          )}

          <button
            type="button"
            onClick={handleTestConnection}
            disabled={saving || testing || !baseUrl.trim() || !model.trim()}
            className="w-full px-4 py-2 border border-line text-ink-light rounded-xl text-[12px] sm:text-[13px] font-medium hover:border-cinnabar hover:text-cinnabar disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            {testing ? '正在测试连接...' : '测试连接'}
          </button>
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
            disabled={saving || testing || !baseUrl.trim() || !model.trim()}
            className="px-5 sm:px-6 py-2.5 bg-cinnabar text-[#f7efe2] rounded-xl text-[13px] sm:text-sm font-semibold hover:bg-cinnabar-deep disabled:opacity-30 disabled:cursor-not-allowed transition-all active:scale-95 shadow-sm"
          >
            {saving ? '保存中...' : '保存 API 设置'}
          </button>
        </div>

        <p className="mt-5 sm:mt-6 text-[10px] sm:text-[11px] text-ink-faint text-center leading-relaxed">
          API Key 仅存储在你的本地设备上，不会上传到任何第三方服务器
        </p>
      </div>
    </div>
  );
}
