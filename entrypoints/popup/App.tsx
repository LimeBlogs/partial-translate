import { AnimatePresence, motion } from 'motion/react';
import {
  type FocusEvent,
  type MouseEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  AutoModeIcon,
  BlockIcon,
  MoonIcon,
  OpenExternalIcon,
  PaletteIcon,
  SparklesIcon,
  SunIcon,
  TranslateIcon,
} from '../../components/Icons';
import { M3LoadingIndicator } from '../../components/M3LoadingIndicator';
import { M3Switch } from '../../components/M3Switch';
import { applyM3TokensToElement } from '../../lib/material-you';
import type { LlmPageStatusResponse, PageStatusResponse } from '../../lib/messages';
import {
  M3_EASE_DECELERATE,
  M3_SPRING_EXPRESSIVE,
  M3_SPRING_SPATIAL,
  M3_TRANSITION_EXIT,
} from '../../lib/motion';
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

interface TooltipState {
  title: string;
  desc: string;
  rect: { left: number; top: number; bottom: number; width: number };
}

function computeTooltipCoords(
  rect: TooltipState['rect'],
  tipW: number,
  tipH: number,
): { x: number; y: number; below: boolean; originX: number } {
  const margin = 12;
  const vw = window.innerWidth;
  const centerX = rect.left + rect.width / 2;
  const x = Math.round(Math.max(margin, Math.min(vw - tipW - margin, centerX - tipW / 2)));
  const below = rect.top - tipH - 10 < margin;
  const y = Math.round(below ? rect.bottom + 10 : rect.top - tipH - 10);
  const originX = Math.round(Math.max(16, Math.min(tipW - 16, centerX - x)));
  return { x, y, below, originX };
}

function PopupTooltip({ tip }: { tip: TooltipState | null }) {
  const tipRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 236, h: 64 });

  useLayoutEffect(() => {
    if (!tip || !tipRef.current) return;
    const w = tipRef.current.offsetWidth;
    const h = tipRef.current.offsetHeight;
    if (w > 0 && h > 0 && (w !== size.w || h !== size.h)) {
      setSize({ w, h });
    }
  }, [tip, size.w, size.h]);

  const coords = tip ? computeTooltipCoords(tip.rect, size.w, size.h) : null;

  return (
    <AnimatePresence>
      {tip && coords && (
        <motion.div
          ref={tipRef}
          key="m3-rich-tooltip"
          role="tooltip"
          className="popup-tooltip"
          style={{
            transformOrigin: `${coords.originX}px ${coords.below ? '0%' : '100%'}`,
          }}
          initial={{
            opacity: 0,
            scale: 0.92,
            x: coords.x,
            y: coords.y + (coords.below ? -8 : 8),
          }}
          animate={{
            opacity: 1,
            scale: 1,
            x: coords.x,
            y: coords.y,
          }}
          exit={{
            opacity: 0,
            scale: 0.94,
            x: coords.x,
            y: coords.y + (coords.below ? -4 : 4),
            transition: M3_TRANSITION_EXIT,
          }}
          transition={M3_SPRING_SPATIAL}
        >
          <motion.div
            key={`${tip.title}-${tip.desc}`}
            initial={{ opacity: 0.25, y: 2 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.14, ease: M3_EASE_DECELERATE }}
          >
            <div className="popup-tooltip-title">
              <span className="popup-tooltip-dot" />
              <span>{tip.title}</span>
            </div>
            <div className="popup-tooltip-desc">{tip.desc}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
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
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const tooltipOpenRef = useRef(false);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  tooltipOpenRef.current = tooltip !== null;

  function clearTipTimers() {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }

  function hideTooltipNow() {
    clearTipTimers();
    setTooltip(null);
  }

  function scheduleHideTooltip() {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setTooltip(null);
    }, 90);
  }

  function showTooltip(title: string, desc: string, el: HTMLElement) {
    clearTipTimers();
    const r = el.getBoundingClientRect();
    const rect = { left: r.left, top: r.top, bottom: r.bottom, width: r.width };
    if (tooltipOpenRef.current) {
      setTooltip({ title, desc, rect });
      return;
    }
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      setTooltip({ title, desc, rect });
    }, 180);
  }

  function bindTip(title: string, desc: string) {
    return {
      onMouseEnter: (e: MouseEvent<HTMLElement>) => showTooltip(title, desc, e.currentTarget),
      onMouseLeave: scheduleHideTooltip,
      onFocus: (e: FocusEvent<HTMLElement>) => showTooltip(title, desc, e.currentTarget),
      onBlur: scheduleHideTooltip,
      onMouseDown: hideTooltipNow,
    };
  }

  useEffect(() => {
    return () => {
      clearTipTimers();
    };
  }, []);

  useEffect(() => {
    void getSettings().then(setSettings);
    const unsub = onSettingsChanged(setSettings);

    void (async () => {
      const tabs = await browser.tabs.query({ active: true, currentWindow: true });
      const tab = tabs[0];
      if (!tab) return;
      if (tab.url) {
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
        .catch(() => { });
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

  async function sendLlmAction(
    type:
      | 'LLM_START_PAGE'
      | 'LLM_RETRANSLATE_PAGE'
      | 'LLM_PAUSE_PAGE'
      | 'LLM_TOGGLE_VISIBILITY'
      | 'LLM_RESTORE_PAGE',
  ) {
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

  const llmConfigured = Boolean(settings.llm.baseUrl.trim() && settings.llm.model.trim());
  const llmPct =
    llmStatus.total > 0 ? Math.min(100, Math.round((llmStatus.done / llmStatus.total) * 100)) : 0;

  const mainLlmLabel =
    llmStatus.status === 'paused'
      ? '继续翻译'
      : llmStatus.status === 'error' && llmStatus.done > 0
        ? '继续重试'
        : llmStatus.status === 'done'
          ? (llmStatus.failed ?? 0) > 0
            ? '补翻漏句'
            : '翻新'
          : '翻译当前页';

  const mainLlmTip =
    llmStatus.status === 'paused'
      ? '从刚才暂停的位置继续翻译剩下的句子'
      : llmStatus.status === 'error' && llmStatus.done > 0
        ? '保留已翻好的内容，重新尝试翻译失败或剩余的句子'
        : llmStatus.status === 'done'
          ? (llmStatus.failed ?? 0) > 0
            ? '只补翻刚才遗漏的句子，并顺带翻译新出现的内容'
            : '翻译新内容：翻译网页新增的内容'
          : '用大模型逐句翻译网页正文';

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
            <div className="popup-subtitle">
              {settings.enabled ? '已启用' : '已禁用'}
            </div>
          </div>
        </div>
        <M3Switch checked={settings.enabled} onChange={toggleEnabled} ariaLabel="总开关" />
      </motion.header>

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
          <span className="popup-pill">
            单词 {pageStatus?.highlightedCount ?? 0} 处
          </span>
          <span className="popup-pill">
            短语 {pageStatus?.phraseCount ?? 0} 处
          </span>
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
          <div className="popup-llm-box">
            <div className="popup-llm-head">
              <div
                className="popup-llm-title"
                {...bindTip('非局部翻译', '用大模型逐句翻译整页正文，短按钮和词组继续交给离线词典')}
              >
                <SparklesIcon size={14} />
                <span>非局部翻译</span>
              </div>
              {llmConfigured && (
                <span className="popup-llm-model" {...bindTip('当前模型', settings.llm.model)}>
                  {settings.llm.model}
                </span>
              )}
            </div>

            {!llmConfigured ? (
              <motion.button
                type="button"
                className="m3-btn-tonal popup-full-btn"
                whileTap={{ scale: 0.97 }}
                transition={M3_SPRING_EXPRESSIVE}
                onClick={() => void browser.runtime.openOptionsPage()}
              >
                <span>去设置页配置大模型</span>
              </motion.button>
            ) : (
              <>
                {llmStatus.status === 'running' && (
                  <div className="popup-llm-progress">
                    <div className="popup-llm-progress-row">
                      <div className="popup-llm-loader-wrap">
                        <M3LoadingIndicator size={22} />
                        <span>
                          正在翻译 {llmStatus.done} / {llmStatus.total} 句
                        </span>
                      </div>
                      <span className="popup-llm-pct">{llmPct}%</span>
                    </div>
                    <div className="popup-llm-track">
                      <div className="popup-llm-fill" style={{ width: `${llmPct}%` }} />
                    </div>
                  </div>
                )}

                {llmStatus.status === 'paused' && (
                  <div className="popup-llm-meta">
                    已暂停 · 已完成 {llmStatus.done} / {llmStatus.total} 句
                  </div>
                )}

                {llmStatus.status === 'done' && (
                  <div className="popup-llm-meta">
                    {(llmStatus.failed ?? 0) > 0
                      ? `已完成 ${llmStatus.done} / ${llmStatus.total} 句 · ${llmStatus.failed} 句未翻`
                      : `已完成本页 ${llmStatus.done} 句翻译`}
                  </div>
                )}

                {llmStatus.status === 'error' && llmStatus.done > 0 && (
                  <div className="popup-llm-meta">
                    已完成 {llmStatus.done} / {llmStatus.total} 句
                  </div>
                )}

                {llmStatus.status === 'error' && llmStatus.error && (
                  <div className="popup-llm-error">{llmStatus.error}</div>
                )}

                <div className="popup-llm-actions">
                  {(llmStatus.status === 'idle' ||
                    llmStatus.status === 'error' ||
                    llmStatus.status === 'paused' ||
                    llmStatus.status === 'done') && (
                      <motion.button
                        type="button"
                        className="m3-btn-filled popup-llm-main-btn"
                        whileTap={{ scale: 0.97 }}
                        transition={M3_SPRING_EXPRESSIVE}
                        {...bindTip(mainLlmLabel, mainLlmTip)}
                        onClick={() => void sendLlmAction('LLM_START_PAGE')}
                      >
                        <span>{mainLlmLabel}</span>
                      </motion.button>
                    )}

                  {llmStatus.status === 'running' && (
                    <motion.button
                      type="button"
                      className="m3-btn-tonal popup-llm-main-btn"
                      whileTap={{ scale: 0.97 }}
                      transition={M3_SPRING_EXPRESSIVE}
                      {...bindTip('暂停', '暂停当前翻译，已经翻出来的译文会保留在页面上')}
                      onClick={() => void sendLlmAction('LLM_PAUSE_PAGE')}
                    >
                      <span>暂停</span>
                    </motion.button>
                  )}

                  {(llmStatus.status === 'done' ||
                    llmStatus.status === 'paused' ||
                    llmStatus.status === 'error') &&
                    llmStatus.done > 0 && (
                      <>
                        <motion.button
                          type="button"
                          className="m3-btn-tonal"
                          whileTap={{ scale: 0.97 }}
                          transition={M3_SPRING_EXPRESSIVE}
                          {...bindTip(
                            llmStatus.hidden ? '显示译文' : '隐藏译文',
                            llmStatus.hidden
                              ? '重新展开刚刚隐藏的译文'
                              : '暂时收起译文，不会清空结果',
                          )}
                          onClick={() => void sendLlmAction('LLM_TOGGLE_VISIBILITY')}
                        >
                          <span>{llmStatus.hidden ? '显示译文' : '隐藏译文'}</span>
                        </motion.button>
                        <motion.button
                          type="button"
                          className="m3-btn-tonal"
                          whileTap={{ scale: 0.97 }}
                          transition={M3_SPRING_EXPRESSIVE}
                          {...bindTip('强制重翻', '跳过本地缓存，让大模型整页翻译')}
                          onClick={() => void sendLlmAction('LLM_RETRANSLATE_PAGE')}
                        >
                          <span>强制重翻</span>
                        </motion.button>
                      </>
                    )}

                  {llmStatus.status !== 'idle' && (
                    <motion.button
                      type="button"
                      className="m3-btn-surface"
                      whileTap={{ scale: 0.97 }}
                      transition={M3_SPRING_EXPRESSIVE}
                      {...bindTip('还原', '移除本页译文，恢复原本的离线生词高亮')}
                      onClick={() => void sendLlmAction('LLM_RESTORE_PAGE')}
                    >
                      <span>还原</span>
                    </motion.button>
                  )}
                </div>
              </>
            )}
          </div>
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
