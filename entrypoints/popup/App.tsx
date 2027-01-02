import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import {
  AutoModeIcon,
  BlockIcon,
  BookIcon,
  MoonIcon,
  OpenExternalIcon,
  PaletteIcon,
  SparklesIcon,
  SunIcon,
  TranslateIcon,
} from '../../components/Icons';
import { M3Switch } from '../../components/M3Switch';
import { applyM3TokensToElement } from '../../lib/material-you';
import type { LlmPageStatusResponse, PageStatusResponse } from '../../lib/messages';
import { M3_EASE_DECELERATE, M3_SPRING_EXPRESSIVE } from '../../lib/motion';
import {
  getSettings,
  isHostBlacklisted,
  normalizeHostname,
  onSettingsChanged,
  updateSettings,
} from '../../lib/storage';
import {
  DEFAULT_SETTINGS,
  SEED_PRESETS,
  type ColorSource,
  type LlmPageStatus,
  type ThemeMode,
  type UserSettings,
} from '../../lib/types';
import { PopupLlmSection, type PopupLlmAction } from './PopupLlmSection';
import { PopupTooltip, usePopupTooltip } from './PopupTooltip';

function isLikelyPdfUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:' && url.protocol !== 'file:') {
      return false;
    }
    const lowerPath = url.pathname.toLowerCase();
    if (lowerPath.endsWith('.pdf')) return true;
    if (url.hostname.toLowerCase() === 'arxiv.org' && lowerPath.startsWith('/pdf/')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export default function App() {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [pageStatus, setPageStatus] = useState<PageStatusResponse | null>(null);
  const [llmStatus, setLlmStatus] = useState<LlmPageStatus>({
    status: 'idle',
    total: 0,
    done: 0,
    hidden: false,
  });
  const [activeTabId, setActiveTabId] = useState<number | null>(null);
  const [activeHost, setActiveHost] = useState<string>('');
  const [activePdfUrl, setActivePdfUrl] = useState<string | null>(null);
  const { tooltip, bindTip } = usePopupTooltip();

  useEffect(() => {
    void getSettings().then(setSettings);
    const unsub = onSettingsChanged(setSettings);

    void (async () => {
      const tabs = await browser.tabs.query({ active: true, currentWindow: true });
      const tab = tabs[0];
      if (!tab) return;
      if (tab.url) {
        if (isLikelyPdfUrl(tab.url)) {
          setActivePdfUrl(tab.url);
        } else {
          setActivePdfUrl(null);
        }
        try {
          const url = new URL(tab.url);
          if (url.protocol === 'http:' || url.protocol === 'https:') {
            setActiveHost(normalizeHostname(url.hostname));
          }
        } catch {
          setActiveHost('');
        }
      }
      if (typeof tab.id === 'number') {
        setActiveTabId(tab.id);
        try {
          const res = (await browser.tabs.sendMessage(tab.id, {
            type: 'GET_PAGE_STATUS',
          })) as PageStatusResponse | undefined;
          if (res) {
            setPageStatus(res);
            if (res.llmStatus) {
              setLlmStatus(res.llmStatus);
            }
          }
        } catch {
          setPageStatus(null);
        }
      }
    })();

    return unsub;
  }, []);

  useEffect(() => {
    if (activeTabId === null || llmStatus.status !== 'running') return;
    const timer = window.setInterval(() => {
      void browser.tabs
        .sendMessage(activeTabId, { type: 'LLM_GET_STATUS' })
        .then((raw) => {
          const res = raw as LlmPageStatusResponse | undefined;
          if (res) setLlmStatus(res);
        })
        .catch(() => {});
    }, 600);
    return () => window.clearInterval(timer);
  }, [activeTabId, llmStatus.status]);

  useEffect(() => {
    const activeSeed =
      settings.colorSource === 'page' && pageStatus?.pageColor
        ? pageStatus.pageColor
        : settings.seedColor;
    applyM3TokensToElement(document.documentElement, activeSeed, settings.themeMode);
  }, [settings.seedColor, settings.colorSource, settings.themeMode, pageStatus?.pageColor]);

  const blacklisted = activeHost ? isHostBlacklisted(activeHost, settings.blacklist) : false;

  async function toggleEnabled(enabled: boolean) {
    const next = await updateSettings({ enabled });
    setSettings(next);
  }

  async function togglePhraseEnabled(phraseEnabled: boolean) {
    const next = await updateSettings({ phraseEnabled });
    setSettings(next);
  }

  async function toggleSelectionEnabled(selectionEnabled: boolean) {
    const next = await updateSettings({ selectionEnabled });
    setSettings(next);
  }

  async function toggleRubyMode(rubyMode: boolean) {
    const next = await updateSettings({ rubyMode });
    setSettings(next);
  }

  async function toggleFocusMode(focusMode: boolean) {
    const next = await updateSettings({ focusMode });
    setSettings(next);
  }

  async function toggleCurrentBlacklist() {
    if (!activeHost) return;
    const nextList = blacklisted
      ? settings.blacklist.filter((item) => normalizeHostname(item) !== activeHost)
      : [...settings.blacklist, activeHost];
    const next = await updateSettings({ blacklist: nextList });
    setSettings(next);
  }

  async function setThemeMode(themeMode: ThemeMode) {
    const next = await updateSettings({ themeMode });
    setSettings(next);
  }

  async function setColorSource(colorSource: ColorSource) {
    const next = await updateSettings({ colorSource });
    setSettings(next);
  }

  async function setSeedColor(seedColor: string) {
    const next = await updateSettings({ seedColor, colorSource: 'seed' });
    setSettings(next);
  }

  async function sendLlmAction(type: PopupLlmAction) {
    if (activeTabId === null) return;
    try {
      const res = (await browser.tabs.sendMessage(activeTabId, {
        type,
      })) as LlmPageStatusResponse | undefined;
      if (res) setLlmStatus(res);
    } catch {
      setLlmStatus((prev) => ({
        ...prev,
        status: 'error',
        error: '当前页面不支持翻译，请刷新网页后重试',
      }));
    }
  }

  function openPdfReader(pdfUrl?: string | null) {
    const base = browser.runtime.getURL('/pdf-viewer.html');
    const target =
      pdfUrl && /^https?:\/\//i.test(pdfUrl)
        ? `${base}?src=${encodeURIComponent(pdfUrl)}`
        : base;
    void browser.tabs.create({ url: target });
  }

  const llmConfigured = Boolean(settings.llm.baseUrl.trim() && settings.llm.model.trim());

  return (
    <div className="popup-shell">
      <PopupTooltip tip={tooltip} />
      <motion.header
        className="popup-header"
        initial={{ opacity: 0, y: -8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: M3_EASE_DECELERATE }}
      >
        <div className="popup-brand">
          <div className="popup-logo">
            <TranslateIcon size={22} />
          </div>
          <div>
            <div className="popup-title">局部翻译</div>
            <div className="popup-subtitle">{settings.enabled ? '已启用' : '已禁用'}</div>
          </div>
        </div>
        <M3Switch checked={settings.enabled} onChange={toggleEnabled} ariaLabel="总开关" />
      </motion.header>

      {activePdfUrl && (
        <motion.section
          className="popup-pdf-banner"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: M3_EASE_DECELERATE }}
        >
          <div className="popup-pdf-banner-text">
            <div className="popup-pdf-banner-title">检测到 PDF 文档</div>
            <div className="popup-pdf-banner-sub">
              {activePdfUrl.startsWith('file:')
                ? '本地 PDF 可打开阅读器后直接拖入阅读'
                : '切换到内置阅读器查看当前在线 PDF'}
            </div>
          </div>
          <motion.button
            type="button"
            className="m3-btn-filled popup-pdf-banner-btn"
            whileTap={{ scale: 0.96 }}
            transition={M3_SPRING_EXPRESSIVE}
            onClick={() => openPdfReader(activePdfUrl)}
          >
            <BookIcon size={15} />
            <span>用阅读器打开</span>
          </motion.button>
        </motion.section>
      )}

      <motion.section
        className="m3-card"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.04, ease: M3_EASE_DECELERATE }}
      >
        <div className="popup-section-label">
          <SparklesIcon size={14} />
          <span>页面</span>
        </div>

        <div className="popup-site-row">
          <span className="popup-hostname">{activeHost || '非普通网页'}</span>
        </div>

        <div className="popup-meta-pills">
          <span className="popup-pill popup-pill-accent">
            领域 · {pageStatus?.domainLabel ?? '未检测'}
          </span>
          <span className="popup-pill">单词 {pageStatus?.highlightedCount ?? 0} 处</span>
          <span className="popup-pill">短语 {pageStatus?.phraseCount ?? 0} 处</span>
          {pageStatus?.pageColor && (
            <span className="popup-pill">
              <span
                className="popup-color-dot"
                style={{ backgroundColor: pageStatus.pageColor }}
              />
              页面主色
            </span>
          )}
        </div>

        <div className="popup-switch-row">
          <div>
            <div className="popup-switch-title">短语匹配</div>
            <div className="popup-switch-sub">虚线标注固定搭配与跨词短语</div>
          </div>
          <M3Switch
            checked={settings.phraseEnabled}
            onChange={togglePhraseEnabled}
            ariaLabel="短语匹配开关"
          />
        </div>

        <div className="popup-switch-row">
          <div>
            <div className="popup-switch-title">划词大爆炸</div>
            <div className="popup-switch-sub">选中英文后悬浮右下角图标拆解查义</div>
          </div>
          <M3Switch
            checked={settings.selectionEnabled}
            onChange={toggleSelectionEnabled}
            ariaLabel="划词大爆炸开关"
          />
        </div>

        <div className="popup-switch-row">
          <div>
            <div className="popup-switch-title">悬浮标注</div>
            <div className="popup-switch-sub">词上方直接显示词性与简短中文</div>
          </div>
          <M3Switch
            checked={settings.rubyMode}
            onChange={toggleRubyMode}
            ariaLabel="悬浮标注开关"
          />
        </div>

        <div className="popup-switch-row">
          <div>
            <div className="popup-switch-title">聚焦模式</div>
            <div className="popup-switch-sub">悬浮查词时淡化其他标注</div>
          </div>
          <M3Switch
            checked={settings.focusMode}
            onChange={toggleFocusMode}
            ariaLabel="聚焦模式开关"
          />
        </div>

        {activeHost && (
          <PopupLlmSection
            model={settings.llm.model}
            configured={llmConfigured}
            llmStatus={llmStatus}
            bindTip={bindTip}
            onAction={(type) => void sendLlmAction(type)}
            onOpenOptions={() => void browser.runtime.openOptionsPage()}
          />
        )}

        {activeHost && (
          <motion.button
            type="button"
            className={`${blacklisted ? 'm3-btn-danger' : 'm3-btn-surface'} popup-full-btn`}
            whileTap={{ scale: 0.97 }}
            transition={M3_SPRING_EXPRESSIVE}
            onClick={toggleCurrentBlacklist}
          >
            <BlockIcon size={16} />
            <span>{blacklisted ? '已拉黑 · 点此恢复翻译' : '将当前网站加入黑名单'}</span>
          </motion.button>
        )}
      </motion.section>

      {activePdfUrl && (
        <motion.section
          className="popup-pdf-banner"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: M3_EASE_DECELERATE }}
        >
          <div className="popup-pdf-banner-text">
            <div className="popup-pdf-banner-title">检测到 PDF 文档</div>
            <div className="popup-pdf-banner-sub">
              {activePdfUrl.startsWith('file:')
                ? '本地 PDF 可打开阅读器后直接拖入阅读'
                : '切换到内置阅读器查看当前在线 PDF'}
            </div>
          </div>
          <motion.button
            type="button"
            className="m3-btn-filled popup-pdf-banner-btn"
            whileTap={{ scale: 0.96 }}
            transition={M3_SPRING_EXPRESSIVE}
            onClick={() => openPdfReader(activePdfUrl)}
          >
            <BookIcon size={15} />
            <span>用阅读器打开</span>
          </motion.button>
        </motion.section>
      )}

      <motion.section
        className="m3-card"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.08, ease: M3_EASE_DECELERATE }}
      >
        <div className="popup-section-label">
          <PaletteIcon size={14} />
          <span>主题</span>
        </div>

        <div className="popup-theme-stack">
          <div className="m3-segmented" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
            {(
              [
                { id: 'auto', label: '跟随系统', icon: <AutoModeIcon size={14} /> },
                { id: 'light', label: '浅色', icon: <SunIcon size={14} /> },
                { id: 'dark', label: '深色', icon: <MoonIcon size={14} /> },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="m3-segmented-btn"
                data-active={settings.themeMode === opt.id}
                onClick={() => setThemeMode(opt.id)}
              >
                {settings.themeMode === opt.id && (
                  <motion.span
                    layoutId="popup-theme-mode-pill"
                    className="m3-segmented-pill"
                    transition={M3_SPRING_EXPRESSIVE}
                  />
                )}
                {opt.icon}
                <span>{opt.label}</span>
              </button>
            ))}
          </div>

          <div className="m3-segmented" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
            {(
              [
                { id: 'seed', label: '自定义配色' },
                { id: 'page', label: '跟随网页取色' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="m3-segmented-btn"
                data-active={settings.colorSource === opt.id}
                onClick={() => setColorSource(opt.id)}
              >
                {settings.colorSource === opt.id && (
                  <motion.span
                    layoutId="popup-color-source-pill"
                    className="m3-segmented-pill"
                    transition={M3_SPRING_EXPRESSIVE}
                  />
                )}
                <span>{opt.label}</span>
              </button>
            ))}
          </div>

          {settings.colorSource === 'seed' && (
            <div className="m3-swatches">
              {SEED_PRESETS.map((preset) => (
                <motion.button
                  key={preset.hex}
                  type="button"
                  title={preset.name}
                  className="m3-swatch"
                  data-selected={settings.seedColor.toLowerCase() === preset.hex.toLowerCase()}
                  style={{ backgroundColor: preset.hex }}
                  whileHover={{ scale: 1.12 }}
                  whileTap={{ scale: 0.92 }}
                  transition={M3_SPRING_EXPRESSIVE}
                  onClick={() => setSeedColor(preset.hex)}
                />
              ))}
            </div>
          )}
        </div>
      </motion.section>

      <motion.footer
        className="popup-footer"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.12, ease: M3_EASE_DECELERATE }}
      >
        <motion.button
          type="button"
          className="m3-btn-tonal popup-footer-pdf-btn"
          whileTap={{ scale: 0.97 }}
          transition={M3_SPRING_EXPRESSIVE}
          {...bindTip('PDF 阅读器', '打开内置阅读器，拖入本地 PDF 或查看在线文档')}
          onClick={() => openPdfReader(activePdfUrl)}
        >
          <BookIcon size={15} />
          <span>PDF</span>
        </motion.button>
        <motion.button
          type="button"
          className="m3-btn-filled popup-full-btn"
          whileHover={{ scale: 1.01 }}
          whileTap={{ scale: 0.97 }}
          transition={M3_SPRING_EXPRESSIVE}
          onClick={() => {
            void browser.runtime.openOptionsPage();
          }}
        >
          <span>打开完整设置</span>
          <OpenExternalIcon size={15} />
        </motion.button>
      </motion.footer>
    </div>
  );
}
