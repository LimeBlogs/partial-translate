import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import {
  AddIcon,
  AutoModeIcon,
  BlockIcon,
  BookIcon,
  CheckCircleIcon,
  DeleteIcon,
  MoonIcon,
  PaletteIcon,
  SearchIcon,
  SunIcon,
  TranslateIcon,
} from '../../components/Icons';
import { applyM3TokensToElement } from '../../lib/material-you';
import type { DictCountsResponse } from '../../lib/messages';
import { M3_EASE_DECELERATE, M3_SPRING_EXPRESSIVE } from '../../lib/motion';
import {
  getSettings,
  normalizeHostname,
  onSettingsChanged,
  updateSettings,
} from '../../lib/storage';
import {
  DEFAULT_SETTINGS,
  EXAM_TAG_META,
  SEED_PRESETS,
  type ColorSource,
  type ExamTag,
  type ThemeMode,
  type UserSettings,
} from '../../lib/types';

type TabId = 'vocab' | 'appearance' | 'blacklist' | 'known';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(103, 80, 164, ${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export default function App() {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [activeTab, setActiveTab] = useState<TabId>('vocab');
  const [counts, setCounts] = useState<DictCountsResponse | null>(null);
  const [domainInput, setDomainInput] = useState('');
  const [knownSearch, setKnownSearch] = useState('');
  const [primaryHex, setPrimaryHex] = useState('#6750A4');

  useEffect(() => {
    void getSettings().then(setSettings);
    const unsub = onSettingsChanged(setSettings);

    void browser.runtime
      .sendMessage({ type: 'GET_DICT_COUNTS' })
      .then((res) => {
        if (res) setCounts(res as DictCountsResponse);
      })
      .catch(() => {});

    return unsub;
  }, []);

  useEffect(() => {
    const tokens = applyM3TokensToElement(
      document.documentElement,
      settings.seedColor,
      settings.themeMode,
    );
    setPrimaryHex(tokens.primary);
  }, [settings.seedColor, settings.themeMode]);

  const filteredKnown = useMemo(() => {
    const q = knownSearch.trim().toLowerCase();
    const sorted = [...settings.knownWords].sort();
    if (!q) return sorted;
    return sorted.filter((w) => w.includes(q));
  }, [settings.knownWords, knownSearch]);

  async function toggleTag(tag: ExamTag) {
    const exists = settings.selectedTags.includes(tag);
    const nextTags = exists
      ? settings.selectedTags.filter((t) => t !== tag)
      : [...settings.selectedTags, tag];
    const next = await updateSettings({ selectedTags: nextTags });
    setSettings(next);
  }

  async function applyTagPreset(tags: ExamTag[]) {
    const next = await updateSettings({ selectedTags: tags });
    setSettings(next);
  }

  async function addBlacklistDomain() {
    const clean = normalizeHostname(domainInput);
    if (!clean) return;
    if (!settings.blacklist.includes(clean)) {
      const next = await updateSettings({
        blacklist: [...settings.blacklist, clean],
      });
      setSettings(next);
    }
    setDomainInput('');
  }

  async function removeBlacklistDomain(host: string) {
    const next = await updateSettings({
      blacklist: settings.blacklist.filter((item) => item !== host),
    });
    setSettings(next);
  }

  async function removeKnownWord(word: string) {
    const next = await updateSettings({
      knownWords: settings.knownWords.filter((w) => w !== word),
    });
    setSettings(next);
  }

  async function clearKnownWords() {
    const next = await updateSettings({ knownWords: [] });
    setSettings(next);
  }

  const navItems: Array<{ id: TabId; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'vocab', label: '词库等级', icon: <BookIcon size={18} />, badge: settings.selectedTags.length },
    { id: 'appearance', label: '外观与主题', icon: <PaletteIcon size={18} /> },
    { id: 'blacklist', label: '网站黑名单', icon: <BlockIcon size={18} />, badge: settings.blacklist.length },
    { id: 'known', label: '已认识词库', icon: <CheckCircleIcon size={18} />, badge: settings.knownWords.length },
  ];

  return (
    <div className="options-layout">
      <aside className="options-rail">
        <div className="options-brand">
          <div className="options-brand-icon">
            <TranslateIcon size={24} />
          </div>
          <div>
            <div className="options-brand-title">局部翻译</div>
            <div className="options-brand-sub">ECDICT 离线语境词典</div>
          </div>
        </div>

        <nav className="options-nav">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className="options-nav-item"
              data-active={activeTab === item.id}
              onClick={() => setActiveTab(item.id)}
            >
              {activeTab === item.id && (
                <motion.span
                  layoutId="options-nav-pill"
                  className="options-nav-pill"
                  transition={M3_SPRING_EXPRESSIVE}
                />
              )}
              {item.icon}
              <span>{item.label}</span>
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span className="options-nav-badge">{item.badge}</span>
              )}
            </button>
          ))}
        </nav>
      </aside>

      <main className="options-main">
        <AnimatePresence mode="wait">
          {activeTab === 'vocab' && (
            <motion.div
              key="vocab"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.24, ease: M3_EASE_DECELERATE }}
            >
              <h1 className="options-heading">词库等级</h1>
              <p className="options-desc">
                勾选你想在网页上自动高亮的词库范围，系统会自动匹配这些词的过去式、复数等常见变形。
              </p>

              <div className="m3-card">
                <div className="options-card-title">快速方案</div>
                <div className="options-card-sub">一键切换常用学习阶段</div>
                <div className="preset-row">
                  <motion.button
                    type="button"
                    className="m3-btn-tonal"
                    whileTap={{ scale: 0.96 }}
                    onClick={() => applyTagPreset(['cet4', 'cet6'])}
                  >
                    四六级备考
                  </motion.button>
                  <motion.button
                    type="button"
                    className="m3-btn-tonal"
                    whileTap={{ scale: 0.96 }}
                    onClick={() => applyTagPreset(['cet6', 'ky', 'toefl', 'ielts'])}
                  >
                    考研与留学
                  </motion.button>
                  <motion.button
                    type="button"
                    className="m3-btn-tonal"
                    whileTap={{ scale: 0.96 }}
                    onClick={() => applyTagPreset(['toefl', 'ielts', 'gre'])}
                  >
                    高阶原版阅读
                  </motion.button>
                </div>

                <div className="tag-grid">
                  {EXAM_TAG_META.map((item) => {
                    const selected = settings.selectedTags.includes(item.id);
                    return (
                      <motion.button
                        key={item.id}
                        type="button"
                        className="tag-card"
                        data-selected={selected}
                        whileHover={{ scale: 1.015 }}
                        whileTap={{ scale: 0.97 }}
                        transition={M3_SPRING_EXPRESSIVE}
                        onClick={() => toggleTag(item.id)}
                      >
                        <div className="tag-card-top">
                          <span>{item.label}</span>
                          {selected && <CheckCircleIcon size={18} />}
                        </div>
                        <div className="tag-card-count">
                          {counts ? `约 ${counts[item.id].toLocaleString()} 词` : item.short}
                        </div>
                      </motion.button>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          )}

          {activeTab === 'appearance' && (
            <motion.div
              key="appearance"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.24, ease: M3_EASE_DECELERATE }}
            >
              <h1 className="options-heading">外观与主题</h1>
              <p className="options-desc">
                完整 Material You 动态配色系统，支持自定义种子色或自动跟随当前网页的主色调。
              </p>

              <div className="options-stack">
                <div className="m3-card">
                  <div className="options-card-title">明暗模式</div>
                  <div className="options-card-sub">控制弹窗、设置页与网页悬浮卡片的深浅色</div>
                  <div className="m3-segmented" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
                    {(
                      [
                        { id: 'auto', label: '跟随系统', icon: <AutoModeIcon size={15} /> },
                        { id: 'light', label: '浅色模式', icon: <SunIcon size={15} /> },
                        { id: 'dark', label: '深色模式', icon: <MoonIcon size={15} /> },
                      ] as Array<{ id: ThemeMode; label: string; icon: React.ReactNode }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className="m3-segmented-btn"
                        data-active={settings.themeMode === opt.id}
                        onClick={() => {
                          void updateSettings({ themeMode: opt.id }).then(setSettings);
                        }}
                      >
                        {settings.themeMode === opt.id && (
                          <motion.span
                            layoutId="options-theme-pill"
                            className="m3-segmented-pill"
                            transition={M3_SPRING_EXPRESSIVE}
                          />
                        )}
                        {opt.icon}
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="m3-card">
                  <div className="options-card-title">取色来源</div>
                  <div className="options-card-sub">
                    选择固定使用你喜欢的种子色，或者让悬浮卡片和下划线自动融入每个网页自身的配色
                  </div>
                  <div
                    className="m3-segmented"
                    style={{ gridTemplateColumns: 'repeat(2, 1fr)', marginBottom: 16 }}
                  >
                    {(
                      [
                        { id: 'seed', label: '自定义主题色' },
                        { id: 'page', label: '跟随网页自动取色' },
                      ] as Array<{ id: ColorSource; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className="m3-segmented-btn"
                        data-active={settings.colorSource === opt.id}
                        onClick={() => {
                          void updateSettings({ colorSource: opt.id }).then(setSettings);
                        }}
                      >
                        {settings.colorSource === opt.id && (
                          <motion.span
                            layoutId="options-source-pill"
                            className="m3-segmented-pill"
                            transition={M3_SPRING_EXPRESSIVE}
                          />
                        )}
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>

                  <div className="color-picker-row">
                    <div className="m3-swatches">
                      {SEED_PRESETS.map((preset) => (
                        <motion.button
                          key={preset.hex}
                          type="button"
                          title={preset.name}
                          className="m3-swatch"
                          data-selected={
                            settings.seedColor.toLowerCase() === preset.hex.toLowerCase()
                          }
                          style={{ backgroundColor: preset.hex }}
                          whileHover={{ scale: 1.12 }}
                          whileTap={{ scale: 0.92 }}
                          transition={M3_SPRING_EXPRESSIVE}
                          onClick={() => {
                            void updateSettings({
                              seedColor: preset.hex,
                              colorSource: 'seed',
                            }).then(setSettings);
                          }}
                        />
                      ))}
                    </div>

                    <label className="color-input-pill">
                      <input
                        type="color"
                        value={settings.seedColor}
                        onChange={(e) => {
                          void updateSettings({
                            seedColor: e.target.value,
                            colorSource: 'seed',
                          }).then(setSettings);
                        }}
                      />
                      <span>自选颜色 {settings.seedColor.toUpperCase()}</span>
                    </label>
                  </div>
                </div>

                <div className="m3-card">
                  <div className="options-card-title">下划线淡雅程度</div>
                  <div className="options-card-sub">调节网页中目标单词下划线的透明度，避免干扰阅读</div>
                  <div className="slider-row">
                    <input
                      type="range"
                      className="m3-slider"
                      min={0.2}
                      max={0.8}
                      step={0.02}
                      value={settings.underlineOpacity}
                      onChange={(e) => {
                        void updateSettings({
                          underlineOpacity: Number(e.target.value),
                        }).then(setSettings);
                      }}
                    />
                    <span>{Math.round(settings.underlineOpacity * 100)}%</span>
                  </div>

                  <div className="preview-box">
                    The Linux{' '}
                    <span
                      style={{
                        textDecorationLine: 'underline',
                        textDecorationThickness: '1.5px',
                        textUnderlineOffset: '3px',
                        textDecorationColor: hexToRgba(primaryHex, settings.underlineOpacity),
                      }}
                    >
                      kernel
                    </span>{' '}
                    manages memory{' '}
                    <span
                      style={{
                        textDecorationLine: 'underline',
                        textDecorationThickness: '1.5px',
                        textUnderlineOffset: '3px',
                        textDecorationColor: hexToRgba(primaryHex, settings.underlineOpacity),
                      }}
                    >
                      allocation
                    </span>{' '}
                    and network{' '}
                    <span
                      style={{
                        textDecorationLine: 'underline',
                        textDecorationThickness: '1.5px',
                        textUnderlineOffset: '3px',
                        textDecorationColor: hexToRgba(primaryHex, settings.underlineOpacity),
                      }}
                    >
                      protocol
                    </span>{' '}
                    stacks efficiently.
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {activeTab === 'blacklist' && (
            <motion.div
              key="blacklist"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.24, ease: M3_EASE_DECELERATE }}
            >
              <h1 className="options-heading">网站黑名单</h1>
              <p className="options-desc">
                加入黑名单的网站将自动关闭高亮和悬浮翻译，子域名也会一并跳过。
              </p>

              <div className="m3-card">
                <form
                  className="input-row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void addBlacklistDomain();
                  }}
                >
                  <input
                    type="text"
                    className="m3-input"
                    placeholder="输入域名，例如 github.com"
                    value={domainInput}
                    onChange={(e) => setDomainInput(e.target.value)}
                  />
                  <motion.button
                    type="submit"
                    className="m3-btn-filled"
                    whileTap={{ scale: 0.96 }}
                    transition={M3_SPRING_EXPRESSIVE}
                  >
                    <AddIcon size={16} />
                    <span>添加</span>
                  </motion.button>
                </form>

                {settings.blacklist.length === 0 ? (
                  <div className="empty-state">黑名单目前是空的，所有网页默认都会开启局部翻译。</div>
                ) : (
                  <div className="list-stack">
                    <AnimatePresence>
                      {settings.blacklist.map((host) => (
                        <motion.div
                          key={host}
                          layout
                          className="list-item"
                          initial={{ opacity: 0, scale: 0.96 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.94 }}
                          transition={M3_SPRING_EXPRESSIVE}
                        >
                          <span className="list-item-text">{host}</span>
                          <button
                            type="button"
                            className="icon-btn"
                            title="移出黑名单"
                            onClick={() => removeBlacklistDomain(host)}
                          >
                            <DeleteIcon size={17} />
                          </button>
                        </motion.div>
                      ))}
                    </AnimatePresence>
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {activeTab === 'known' && (
            <motion.div
              key="known"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.24, ease: M3_EASE_DECELERATE }}
            >
              <h1 className="options-heading">已认识词库</h1>
              <p className="options-desc">
                你在悬浮卡片上点过“已认识”的单词会收在这里，不再于网页中标出。随时可以点叉恢复。
              </p>

              <div className="m3-card">
                <div className="input-row">
                  <div className="search-wrap">
                    <SearchIcon size={18} />
                    <input
                      type="text"
                      className="m3-input"
                      placeholder="搜索已认识的单词"
                      value={knownSearch}
                      onChange={(e) => setKnownSearch(e.target.value)}
                    />
                  </div>
                  {settings.knownWords.length > 0 && (
                    <motion.button
                      type="button"
                      className="m3-btn-danger"
                      whileTap={{ scale: 0.96 }}
                      onClick={clearKnownWords}
                    >
                      清空全部
                    </motion.button>
                  )}
                </div>

                {filteredKnown.length === 0 ? (
                  <div className="empty-state">
                    {settings.knownWords.length === 0
                      ? '还没有标记过已认识的单词。'
                      : '没有找到匹配的单词。'}
                  </div>
                ) : (
                  <div className="known-grid">
                    <AnimatePresence>
                      {filteredKnown.map((word) => (
                        <motion.span
                          key={word}
                          layout
                          className="known-chip"
                          initial={{ opacity: 0, scale: 0.9 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.85 }}
                          transition={M3_SPRING_EXPRESSIVE}
                        >
                          <span>{word}</span>
                          <button
                            type="button"
                            className="known-chip-remove"
                            title="恢复高亮"
                            onClick={() => removeKnownWord(word)}
                          >
                            <DeleteIcon size={14} />
                          </button>
                        </motion.span>
                      ))}
                    </AnimatePresence>
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}

