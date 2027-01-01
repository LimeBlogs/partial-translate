import { AnimatePresence, motion } from 'motion/react';
import { type ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import { GlossaryManager } from '../../components/GlossaryManager';
import { LlmSettingsPanel } from '../../components/LlmSettingsPanel';
import {
  AddIcon,
  AutoModeIcon,
  BlockIcon,
  BookIcon,
  CheckCircleIcon,
  ChevronRightIcon,
  DeleteIcon,
  DownloadIcon,
  InfoIcon,
  ListAltIcon,
  MoonIcon,
  OpenExternalIcon,
  PaletteIcon,
  SearchIcon,
  SparklesIcon,
  SunIcon,
  TranslateIcon,
  UploadIcon,
} from '../../components/Icons';
import { M3Switch } from '../../components/M3Switch';
import {
  exportFullBackup,
  importFullBackup,
  type BackupRestoreMode,
} from '../../lib/backup';
import { GLOSSARY_STORAGE_KEY, loadGlossaries } from '../../lib/glossary';
import { applyM3TokensToElement } from '../../lib/material-you';
import type { DictCountsResponse } from '../../lib/messages';
import about from './styles/about.module.css';
import controls from './styles/controls.module.css';
import layout from './styles/layout.module.css';
import panels from './styles/panels.module.css';
import {
  M3_EASE_DECELERATE,
  M3_SPRING_EXPRESSIVE,
  M3_SPRING_SPATIAL,
  M3_TRANSITION_EXIT,
} from '../../lib/motion';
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
  type CardAnimationStyle,
  type CardTriggerMode,
  type ColorSource,
  type ExamTag,
  type PosEngine,
  type QuickSearchShortcut,
  type RubyRenderMode,
  type ThemeMode,
  type UserSettings,
} from '../../lib/types';

type TabId = 'vocab' | 'glossaries' | 'llm' | 'appearance' | 'blacklist' | 'known' | 'about';

interface CreditEntry {
  name: string;
  license: string;
  desc: string;
  url: string;
}

const CORE_CREDITS: CreditEntry[] = [
  {
    name: 'ECDICT',
    license: 'MIT',
    desc: '离线英汉词典与考级释义',
    url: 'https://github.com/skywind3000/ECDICT',
  },
  {
    name: 'english-phrases',
    license: 'CC BY-SA 4.0',
    desc: '固定短语与中英文例句',
    url: 'https://github.com/Akiyama-sama/english-phrases',
  },
  {
    name: 'UD_English-EWT',
    license: 'CC BY-SA 4.0',
    desc: '英文网页语料库，用于训练平均感知器词性模型',
    url: 'https://github.com/UniversalDependencies/UD_English-EWT',
  },
  {
    name: 'wink-nlp',
    license: 'MIT',
    desc: '本地句子词性分析',
    url: 'https://github.com/winkjs/wink-nlp',
  },
  {
    name: 'Material Color Utilities',
    license: 'Apache 2.0',
    desc: 'Material You 动态配色算法',
    url: 'https://github.com/material-foundation/material-color-utilities',
  },
];

const STACK_CREDITS: Array<{ name: string; url: string }> = [
  { name: 'WXT', url: 'https://github.com/wxt-dev/wxt' },
  { name: 'React', url: 'https://github.com/facebook/react' },
  { name: 'Motion', url: 'https://github.com/motiondivision/motion' },
  { name: 'TypeScript', url: 'https://github.com/microsoft/TypeScript' },
  { name: 'Vite', url: 'https://github.com/vitejs/vite' },
];

const REPO_URL = 'https://github.com/LimeBlogs/partial-translate';
const PRIVACY_URL = 'https://github.com/LimeBlogs/partial-translate/blob/main/PRIVACY.md';

const PRIVACY_SECTIONS: Record<
  'zh' | 'en',
  {
    intro: string;
    items: Array<{ title: string; body: string }>;
  }
> = {
  zh: {
    intro:
      '本扩展「局部翻译」非常重视您的隐私。离线词典、生词高亮与快捷查词等核心功能均在本地浏览器中离线运行；联网功能均为可选，仅在您主动配置或手动触发时才会发起请求。',
    items: [
      {
        title: '1. 不收集任何个人数据',
        body: '不包含任何统计分析、广告追踪或遥测代码，开发者不运营后端服务器，不会收集、存储、上传或出售您的个人身份信息、浏览历史、API 密钥或网页内容。',
      },
      {
        title: '2. 核心功能本地离线处理',
        body: '仅在浏览器本地内存中读取页面文本与样式，用于识别单词短语、词性标注、领域判断、快捷查词与动态取色。未手动触发可选联网功能时，网页正文不会发送到任何外部服务器。',
      },
      {
        title: '3. 本地数据存储',
        body: '偏好设置、黑名单、已认识词库、自定义与订阅词表、大模型配置及 API Key、以及本地翻译缓存（上限 10,000 句，可随时一键清空且不计入备份导出）均仅保存在浏览器本地存储中，不会上传给开发者。',
      },
      {
        title: '4. 可选的必应网络释义',
        body: '仅在开启「必应网络释义」且在大爆炸卡片中下滑加载或查询离线未收录词时，才会将当前单个英文词发送至 cn.bing.com，不包含浏览记录或网页全文，可随时关闭。',
      },
      {
        title: '5. 可选的远程词表订阅',
        body: '仅在您主动填入远程词表链接进行元信息预读或手动拉取同步时，扩展才会直接向您指定的该地址发起只读请求以读取词表内容。',
      },
      {
        title: '6. 可选的大模型翻译（用户自配接口）',
        body: '本扩展不托管或代理任何大模型服务。仅在您自行填写 OpenAI 兼容接口并主动拉取模型、测试连接、点击整页翻译或在大爆炸卡片切到「翻译」页时，才会将待翻译句与必要上下文直接发往您自选的服务商，不经过开发者。',
      },
    ],
  },
  en: {
    intro:
      'Partial Translation values your privacy. Core features like offline dictionary lookup, vocabulary highlighting, and quick search run entirely offline in your browser; network features are optional and only run when you explicitly trigger them.',
    items: [
      {
        title: '1. No Personal Data Collection',
        body: 'Contains no analytics, ads, tracking, or telemetry. The developer runs no backend servers and never collects, stores, transmits, or sells your personal info, browsing history, API keys, or webpage content.',
      },
      {
        title: '2. Local Processing for Core Features',
        body: 'Reads webpage text and styles locally in memory solely for word and phrase matching, local POS tagging, topic detection, quick search, and accent color extraction. Unless you trigger an optional network feature, no page content leaves your browser.',
      },
      {
        title: '3. Local Data Storage',
        body: 'Preferences, blacklist, known words, custom and subscribed glossaries, LLM configuration and API key, and local translation cache (up to 10,000 sentences, clearable anytime and excluded from backups) are stored only in browser local storage.',
      },
      {
        title: '4. Optional Bing Web Definitions',
        body: 'Only when Bing Web Definitions is enabled and you scroll or query an unlisted word in the Big Bang card is that single word sent to cn.bing.com, with no browsing history or full page content.',
      },
      {
        title: '5. Optional Remote Glossary Subscriptions',
        body: 'Only when you enter a remote glossary URL to preview metadata or manually sync does the extension send a direct read-only request to the URL you provided.',
      },
      {
        title: '6. Optional LLM Translation (User-Configured)',
        body: 'No LLM service is hosted or proxied by the developer. Only when you configure your own OpenAI-compatible endpoint and manually fetch models, test connection, run page translation, or open the Big Bang Translate tab are the target text and needed context sent directly to your chosen provider.',
      },
    ],
  },
};

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(103, 80, 164, ${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const VALID_TABS: TabId[] = [
  'vocab',
  'glossaries',
  'llm',
  'appearance',
  'blacklist',
  'known',
  'about',
];

function readTabFromHash(): TabId {
  const raw = window.location.hash.replace(/^#/, '').trim() as TabId;
  return VALID_TABS.includes(raw) ? raw : 'vocab';
}

export default function App() {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [activeTab, setActiveTab] = useState<TabId>(readTabFromHash);
  const [tabDirection, setTabDirection] = useState<number>(1);
  const [counts, setCounts] = useState<DictCountsResponse | null>(null);
  const [domainInput, setDomainInput] = useState('');
  const [knownSearch, setKnownSearch] = useState('');
  const [primaryHex, setPrimaryHex] = useState('#0B57D0');
  const [privacyLang, setPrivacyLang] = useState<'zh' | 'en'>('zh');
  const [aboutOpenSection, setAboutOpenSection] = useState<'none' | 'privacy' | 'credits'>('none');
  const [glossaryCount, setGlossaryCount] = useState<number>(1);
  const [restoreMode, setRestoreMode] = useState<BackupRestoreMode>('merge');
  const [backupNotice, setBackupNotice] = useState<{ text: string; isError?: boolean } | null>(
    null,
  );
  const backupFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void getSettings().then(setSettings);
    const unsub = onSettingsChanged(setSettings);
    const onHashChange = () => {
      setActiveTab(readTabFromHash());
    };
    window.addEventListener('hashchange', onHashChange);
    void loadGlossaries().then((list) => setGlossaryCount(list.length));

    const storageListener = (
      changes: Record<string, { newValue?: unknown }>,
      areaName: string,
    ) => {
      if (areaName === 'local' && changes[GLOSSARY_STORAGE_KEY]) {
        const list = changes[GLOSSARY_STORAGE_KEY].newValue;
        if (Array.isArray(list)) setGlossaryCount(list.length);
      }
    };
    browser.storage.onChanged.addListener(storageListener);

    void browser.runtime
      .sendMessage({ type: 'GET_DICT_COUNTS' })
      .then((res) => {
        if (res) setCounts(res as DictCountsResponse);
      })
      .catch(() => { });

    return () => {
      unsub();
      window.removeEventListener('hashchange', onHashChange);
      browser.storage.onChanged.removeListener(storageListener);
    };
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
    const wordItems = settings.knownWords.map((text) => ({ text, kind: 'word' as const }));
    const phraseItems = settings.knownPhrases.map((text) => ({ text, kind: 'phrase' as const }));
    const combined = [...phraseItems, ...wordItems].sort((a, b) => a.text.localeCompare(b.text));
    if (!q) return combined;
    return combined.filter((item) => item.text.includes(q));
  }, [settings.knownWords, settings.knownPhrases, knownSearch]);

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

  async function removeKnownItem(text: string, kind: 'word' | 'phrase') {
    if (kind === 'phrase') {
      const next = await updateSettings({
        knownPhrases: settings.knownPhrases.filter((p) => p !== text),
      });
      setSettings(next);
      return;
    }
    const next = await updateSettings({
      knownWords: settings.knownWords.filter((w) => w !== text),
    });
    setSettings(next);
  }

  async function clearKnownWords() {
    const next = await updateSettings({ knownWords: [], knownPhrases: [] });
    setSettings(next);
  }

  const totalKnownCount = settings.knownWords.length + settings.knownPhrases.length;
  const appVersion = browser.runtime.getManifest().version || '0.0.0';

  async function handleExportBackup() {
    try {
      const json = await exportFullBackup(appVersion);
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const dateTag = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `partial-translate-backup-${dateTag}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setBackupNotice({ text: '已导出完整备份文件' });
    } catch {
      setBackupNotice({ text: '导出备份失败', isError: true });
    }
  }

  async function handleImportBackup(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const raw = await file.text();
      const res = await importFullBackup(raw, restoreMode);
      setSettings(res.settings);
      setGlossaryCount(res.glossaries.length);
      setBackupNotice({ text: res.summary });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '导入备份失败';
      setBackupNotice({ text: msg, isError: true });
    }
  }

  const navItems: Array<{ id: TabId; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'vocab', label: '词库等级', icon: <BookIcon size={20} />, badge: settings.selectedTags.length },
    { id: 'glossaries', label: '自定义词表', icon: <ListAltIcon size={20} /> },
    { id: 'llm', label: '大模型翻译', icon: <SparklesIcon size={20} /> },
    { id: 'appearance', label: '外观与主题', icon: <PaletteIcon size={20} /> },
    { id: 'blacklist', label: '网站黑名单', icon: <BlockIcon size={20} />, badge: settings.blacklist.length },
    { id: 'known', label: '已认识词库', icon: <CheckCircleIcon size={20} />, badge: totalKnownCount },
    { id: 'about', label: '关于与致谢', icon: <InfoIcon size={20} /> },
  ];

  function selectTab(nextTab: TabId) {
    if (nextTab === activeTab) return;
    const prevIdx = navItems.findIndex((item) => item.id === activeTab);
    const nextIdx = navItems.findIndex((item) => item.id === nextTab);
    setTabDirection(nextIdx >= prevIdx ? 1 : -1);
    setActiveTab(nextTab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const pageTransition = {
    initial: (dir: number) => ({ opacity: 0, x: dir * 24, scale: 0.988 }),
    animate: { opacity: 1, x: 0, scale: 1 },
    exit: (dir: number) => ({ opacity: 0, x: dir * -18, scale: 0.988 }),
    transition: { duration: 0.26, ease: M3_EASE_DECELERATE },
  };

  return (
    <div className={layout.layout}>
      <header className={layout.topbar}>
        <div className={layout.brand}>
          <div className={layout.brandIcon}>
            <TranslateIcon size={22} />
          </div>
          <div className={layout.brandTitle}>局部翻译</div>
        </div>
        <span className={about.version}>v{appVersion}</span>
      </header>

      <main className={layout.main}>
        <AnimatePresence mode="wait" custom={tabDirection}>
          {activeTab === 'vocab' && (
            <motion.div
              key="vocab"
              custom={tabDirection}
              variants={pageTransition}
              initial="initial"
              animate="animate"
              exit="exit"
              transition={pageTransition.transition}
            >
              <h1 className={layout.heading}>词库等级</h1>
              <p className={layout.desc}>
                勾选你想在网页上自动高亮的词库范围，系统会自动匹配。
              </p>

              <div className={layout.stack}>
                <div
                  className="m3-card"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 16,
                  }}
                >
                  <div>
                    <div className={layout.cardTitle}>短语匹配</div>
                    <div className={layout.cardSub} style={{ marginBottom: 0 }}>
                      以虚线标出并展示例句和短语内目标词。
                    </div>
                  </div>
                  <M3Switch
                    checked={settings.phraseEnabled}
                    onChange={(phraseEnabled) => {
                      void updateSettings({ phraseEnabled }).then(setSettings);
                    }}
                    ariaLabel="短语匹配开关"
                  />
                </div>

                <div
                  className="m3-card"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 16,
                  }}
                >
                  <div>
                    <div className={layout.cardTitle}>划词翻译与大爆炸</div>
                    <div className={layout.cardSub} style={{ marginBottom: 0 }}>
                      选中英文后在右下角显示图标，鼠标悬浮自动大爆炸，过滤无关数字与符号并逐个查义。
                    </div>
                  </div>
                  <M3Switch
                    checked={settings.selectionEnabled}
                    onChange={(selectionEnabled) => {
                      void updateSettings({ selectionEnabled }).then(setSettings);
                    }}
                    ariaLabel="划词大爆炸开关"
                  />
                </div>

                <div className="m3-card">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 16,
                    }}
                  >
                    <div>
                      <div className={layout.cardTitle}>悬浮标注模式</div>
                      <div className={layout.cardSub} style={{ marginBottom: 0 }}>
                        开启后在可视区域内的目标词和短语正上方直接悬浮显示词性与简短中文，不破坏原网页布局。
                      </div>
                    </div>
                    <M3Switch
                      checked={settings.rubyMode}
                      onChange={(rubyMode) => {
                        void updateSettings({ rubyMode }).then(setSettings);
                      }}
                      ariaLabel="悬浮标注模式开关"
                    />
                  </div>
                  <AnimatePresence initial={false}>
                    {settings.rubyMode && (
                      <motion.div
                        key="ruby-render-mode-sub"
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.24, ease: M3_EASE_DECELERATE }}
                        style={{ overflow: 'hidden' }}
                      >
                        <div
                          style={{
                            marginTop: 14,
                            paddingTop: 14,
                            borderTop: '1px solid var(--md-sys-color-outline-variant)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 12,
                            flexWrap: 'wrap',
                          }}
                        >
                          <div>
                            <div className={layout.cardTitle} style={{ fontSize: 13.5, marginBottom: 2 }}>
                              渲染方案
                            </div>
                            <div className={layout.cardSub} style={{ marginBottom: 0, fontSize: 12.5 }}>
                              {settings.rubyRenderMode === 'light'
                                ? '轻量模式内存占用极低，适合刷 X、信息流与长文章'
                                : 'Shadow DOM 样式更稳，复杂排版站点不易串样式'}
                            </div>
                          </div>
                          <div
                            className="m3-segmented"
                            style={{
                              gridTemplateColumns: 'repeat(2, 1fr)',
                              marginBottom: 0,
                              width: 'auto',
                              minWidth: 210,
                            }}
                          >
                            {(
                              [
                                { id: 'shadow', label: 'Shadow DOM' },
                                { id: 'light', label: '轻量模式' },
                              ] as Array<{ id: RubyRenderMode; label: string }>
                            ).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                className="m3-segmented-btn"
                                data-active={settings.rubyRenderMode === opt.id}
                                onClick={() => {
                                  void updateSettings({ rubyRenderMode: opt.id }).then(setSettings);
                                }}
                              >
                                {settings.rubyRenderMode === opt.id && (
                                  <motion.span
                                    layoutId="options-ruby-render-pill"
                                    className="m3-segmented-pill"
                                    transition={M3_SPRING_EXPRESSIVE}
                                  />
                                )}
                                <span>{opt.label}</span>
                              </button>
                            ))}
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <div
                  className="m3-card"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 16,
                  }}
                >
                  <div>
                    <div className={layout.cardTitle}>聚焦模式</div>
                    <div className={layout.cardSub} style={{ marginBottom: 0 }}>
                      开启后，鼠标悬浮某个词查看释义时自动隐藏同一句话内其他词的下划线和悬浮标注。
                    </div>
                  </div>
                  <M3Switch
                    checked={settings.focusMode}
                    onChange={(focusMode) => {
                      void updateSettings({ focusMode }).then(setSettings);
                    }}
                    ariaLabel="聚焦模式开关"
                  />
                </div>

                <div className="m3-card">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 16,
                    }}
                  >
                    <div>
                      <div className={layout.cardTitle}>必应网络释义</div>
                      <div className={layout.cardSub} style={{ marginBottom: 0 }}>
                        仅在大爆炸卡片下滑或查到离线冷门词时，按需联网获取必应词典的网络释义与语境说明。
                      </div>
                    </div>
                    <M3Switch
                      checked={settings.bingWebEnabled}
                      onChange={(bingWebEnabled) => {
                        void updateSettings({ bingWebEnabled }).then(setSettings);
                      }}
                      ariaLabel="必应网络释义开关"
                    />
                  </div>

                  <AnimatePresence initial={false}>
                    {settings.bingWebEnabled && (
                      <motion.div
                        key="broad-mode-sub"
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.24, ease: M3_EASE_DECELERATE }}
                        style={{ overflow: 'hidden' }}
                      >
                        <div
                          style={{
                            marginTop: 14,
                            paddingTop: 14,
                            borderTop: '1px solid var(--md-sys-color-outline-variant)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 16,
                          }}
                        >
                          <div>
                            <div className={layout.cardTitle} style={{ fontSize: 14 }}>
                              大爆炸宽泛模式
                            </div>
                            <div className={layout.cardSub} style={{ marginBottom: 0 }}>
                              开启后不再限制离线词典必须收录，冷门词、专有名词及 GPT-4、Web3 等也能一起炸开查义；关闭则只保留本地词典能查到的词。
                            </div>
                          </div>
                          <M3Switch
                            checked={settings.bigBangBroadMode}
                            onChange={(bigBangBroadMode) => {
                              void updateSettings({ bigBangBroadMode }).then(setSettings);
                            }}
                            ariaLabel="大爆炸宽泛模式开关"
                          />
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <div className="m3-card">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 16,
                    }}
                  >
                    <div>
                      <div className={layout.cardTitle}>离开单词立即收起词卡</div>
                      <div className={layout.cardSub} style={{ marginBottom: 0 }}>
                        开启后仅在光标停留在单词上时显示词卡，移入词卡区域不会保持显示，也不遮挡下方点击。
                      </div>
                    </div>
                    <M3Switch
                      checked={settings.strictHoverOnly}
                      onChange={(strictHoverOnly) => {
                        void updateSettings({ strictHoverOnly }).then(setSettings);
                      }}
                      ariaLabel="离开单词立即收起词卡开关"
                    />
                  </div>
                </div>

                <div className="m3-card">
                  <div className={layout.cardTitle}>语境词性引擎</div>
                  <div className={layout.cardSub}>
                    按需加载当前所选引擎，在后台单实例离线运行，切换后立即生效
                  </div>
                  <div className="m3-segmented" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
                    {(
                      [
                        { id: 'perceptron', label: 'Averaged Perceptron · 精准' },
                        { id: 'wink', label: 'wink-nlp · 轻量' },
                      ] as Array<{ id: PosEngine; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className="m3-segmented-btn"
                        data-active={settings.posEngine === opt.id}
                        onClick={() => {
                          void updateSettings({ posEngine: opt.id }).then(setSettings);
                        }}
                      >
                        {settings.posEngine === opt.id && (
                          <motion.span
                            layoutId="options-pos-engine-pill"
                            className="m3-segmented-pill"
                            transition={M3_SPRING_EXPRESSIVE}
                          />
                        )}
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="m3-card">
                  <div className={layout.cardTitle}>快速方案</div>
                  <div className={layout.cardSub}>一键切换常用学习阶段</div>
                  <div className={panels.presetRow}>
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
                      onClick={() => applyTagPreset(['toefl', 'ielts', 'gre', 'adv'])}
                    >
                      高阶原版阅读
                    </motion.button>
                  </div>

                  <div className={panels.tagGrid}>
                    {EXAM_TAG_META.map((item) => {
                      const selected = settings.selectedTags.includes(item.id);
                      return (
                        <motion.button
                          key={item.id}
                          type="button"
                          className={panels.tagCard}
                          data-selected={selected}
                          whileHover={{ scale: 1.015 }}
                          whileTap={{ scale: 0.97 }}
                          transition={M3_SPRING_EXPRESSIVE}
                          onClick={() => toggleTag(item.id)}
                        >
                          <div className={panels.tagCardTop}>
                            <span>{item.label}</span>
                            {selected && <CheckCircleIcon size={18} />}
                          </div>
                          <div className={panels.tagCardCount}>
                            {counts ? `约 ${counts[item.id].toLocaleString()} 词` : item.short}
                          </div>
                        </motion.button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </motion.div>
          )}

          {activeTab === 'llm' && (
            <motion.div
              key="llm"
              custom={tabDirection}
              variants={pageTransition}
              initial="initial"
              animate="animate"
              exit="exit"
              transition={pageTransition.transition}
            >
              <LlmSettingsPanel
                config={settings.llm}
                onChange={(patch) => {
                  const nextLlm = { ...settings.llm, ...patch };
                  setSettings((prev) => ({ ...prev, llm: nextLlm }));
                  void updateSettings({ llm: nextLlm });
                }}
              />
            </motion.div>
          )}

          {activeTab === 'appearance' && (
            <motion.div
              key="appearance"
              custom={tabDirection}
              variants={pageTransition}
              initial="initial"
              animate="animate"
              exit="exit"
              transition={pageTransition.transition}
            >
              <h1 className={layout.heading}>外观与主题</h1>
              <p className={layout.desc}>
                支持自定义种子色或自动跟随当前网页的主色调。
              </p>

              <div className={layout.stack}>
                <div className="m3-card">
                  <div className={layout.cardTitle}>明暗模式</div>
                  <div className={layout.cardSub}>控制弹窗、设置页与网页悬浮卡片的深浅色</div>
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
                  <div className={layout.cardTitle}>取色来源</div>
                  <div className={layout.cardSub}>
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

                  <div className={panels.colorPickerRow}>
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

                    <label className={panels.colorInputPill}>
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
                  <div className={layout.cardTitle}>下划线淡雅程度</div>
                  <div className={layout.cardSub}>
                    实线为目标单词，虚线为固定短语，调节透明度避免干扰阅读
                  </div>
                  <div className={controls.sliderRow}>
                    <input
                      type="range"
                      className={controls.slider}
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

                  <div className={panels.previewBox}>
                    The Linux{' '}
                    <span
                      style={{
                        textDecorationLine: 'underline',
                        textDecorationStyle: 'solid',
                        textDecorationThickness: '1.5px',
                        textUnderlineOffset: '3px',
                        textDecorationColor: hexToRgba(primaryHex, settings.underlineOpacity),
                      }}
                    >
                      kernel
                    </span>{' '}
                    should not{' '}
                    <span
                      style={{
                        textDecorationLine: 'underline',
                        textDecorationStyle: 'dashed',
                        textDecorationThickness: '1.5px',
                        textUnderlineOffset: '3px',
                        textDecorationColor: hexToRgba(primaryHex, settings.underlineOpacity),
                      }}
                    >
                      take memory allocation for granted
                    </span>{' '}
                    when handling network{' '}
                    <span
                      style={{
                        textDecorationLine: 'underline',
                        textDecorationStyle: 'solid',
                        textDecorationThickness: '1.5px',
                        textUnderlineOffset: '3px',
                        textDecorationColor: hexToRgba(primaryHex, settings.underlineOpacity),
                      }}
                    >
                      protocol
                    </span>{' '}
                    stacks.
                  </div>
                </div>

                <div className="m3-card">
                  <div className={layout.cardTitle}>词卡触发方式</div>
                  <div className={layout.cardSub}>
                    选择如何唤出单词卡片，改为快捷键或点击可彻底避免平时晃动鼠标误触
                  </div>
                  <div
                    className="m3-segmented"
                    style={{ gridTemplateColumns: 'repeat(4, 1fr)', marginBottom: 0 }}
                  >
                    {(
                      [
                        { id: 'hover', label: '鼠标悬停' },
                        { id: 'alt-hover', label: 'Alt + 悬停' },
                        { id: 'ctrl-hover', label: 'Ctrl + 悬停' },
                        { id: 'click', label: '点击单词' },
                      ] as Array<{ id: CardTriggerMode; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className="m3-segmented-btn"
                        data-active={settings.cardTrigger === opt.id}
                        onClick={() => {
                          void updateSettings({ cardTrigger: opt.id }).then(setSettings);
                        }}
                      >
                        {settings.cardTrigger === opt.id && (
                          <motion.span
                            layoutId="options-card-trigger-pill"
                            className="m3-segmented-pill"
                            transition={M3_SPRING_EXPRESSIVE}
                          />
                        )}
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="m3-card">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 16,
                      marginBottom: settings.quickSearchEnabled ? 16 : 0,
                    }}
                  >
                    <div>
                      <div className={layout.cardTitle}>快捷查词面板</div>
                      <div className={layout.cardSub} style={{ marginBottom: 0 }}>
                        在任意网页按快捷键唤出搜索框，实时查英文单词、短语或用中文反查
                      </div>
                    </div>
                    <M3Switch
                      checked={settings.quickSearchEnabled}
                      onChange={(quickSearchEnabled) => {
                        void updateSettings({ quickSearchEnabled }).then(setSettings);
                      }}
                      ariaLabel="快捷查词面板开关"
                    />
                  </div>
                  {settings.quickSearchEnabled && (
                    <div
                      className="m3-segmented"
                      style={{ gridTemplateColumns: 'repeat(4, 1fr)', marginBottom: 0 }}
                    >
                      {(
                        [
                          { id: 'ctrl-space', label: 'Ctrl + 空格' },
                          { id: 'alt-space', label: 'Alt + 空格' },
                          { id: 'ctrl-shift-k', label: 'Ctrl + Shift + K' },
                          { id: 'alt-q', label: 'Alt + Q' },
                        ] as Array<{ id: QuickSearchShortcut; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className="m3-segmented-btn"
                          data-active={settings.quickSearchShortcut === opt.id}
                          onClick={() => {
                            void updateSettings({ quickSearchShortcut: opt.id }).then(setSettings);
                          }}
                        >
                          {settings.quickSearchShortcut === opt.id && (
                            <motion.span
                              layoutId="options-quick-search-shortcut-pill"
                              className="m3-segmented-pill"
                              transition={M3_SPRING_EXPRESSIVE}
                            />
                          )}
                          <span>{opt.label}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="m3-card">
                  <div className={layout.cardTitle}>词卡出场动效</div>
                  <div className={layout.cardSub}>
                    选择词卡弹出和收起时的过渡风格，不喜欢动画可直接选瞬间直出
                  </div>
                  <div
                    className="m3-segmented"
                    style={{ gridTemplateColumns: 'repeat(4, 1fr)', marginBottom: 0 }}
                  >
                    {(
                      [
                        { id: 'fade', label: '柔和浮现' },
                        { id: 'spring', label: '灵动弹跳' },
                        { id: 'reveal', label: '顺势展开' },
                        { id: 'none', label: '瞬间直出' },
                      ] as Array<{ id: CardAnimationStyle; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className="m3-segmented-btn"
                        data-active={settings.cardAnimation === opt.id}
                        onClick={() => {
                          void updateSettings({ cardAnimation: opt.id }).then(setSettings);
                        }}
                      >
                        {settings.cardAnimation === opt.id && (
                          <motion.span
                            layoutId="options-card-animation-pill"
                            className="m3-segmented-pill"
                            transition={M3_SPRING_EXPRESSIVE}
                          />
                        )}
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {settings.cardTrigger !== 'click' && (
                  <div className="m3-card">
                    <div className={layout.cardTitle}>词卡悬浮延迟</div>
                    <div className={layout.cardSub}>
                      设置光标停留在目标单词或短语上多久后弹出词卡，调高可减少划过时误触
                    </div>
                    <div className={controls.sliderRow}>
                      <input
                        type="range"
                        className={controls.slider}
                        min={0}
                        max={1000}
                        step={20}
                        value={settings.hoverDelayMs}
                        onChange={(e) => {
                          void updateSettings({
                            hoverDelayMs: Number(e.target.value),
                          }).then(setSettings);
                        }}
                      />
                      <span style={{ minWidth: 58, textAlign: 'right' }}>
                        {settings.hoverDelayMs === 0 ? '立即' : `${settings.hoverDelayMs} ms`}
                      </span>
                    </div>
                    <div className={panels.presetRow} style={{ marginTop: 12, marginBottom: 0 }}>
                      {[
                        { label: '立即', ms: 0 },
                        { label: '灵敏', ms: 120 },
                        { label: '适中', ms: 300 },
                        { label: '防误触', ms: 500 },
                      ].map((preset) => (
                        <motion.button
                          key={preset.ms}
                          type="button"
                          className={
                            settings.hoverDelayMs === preset.ms ? 'm3-btn-filled' : 'm3-btn-tonal'
                          }
                          whileTap={{ scale: 0.96 }}
                          transition={M3_SPRING_EXPRESSIVE}
                          onClick={() => {
                            void updateSettings({ hoverDelayMs: preset.ms }).then(setSettings);
                          }}
                        >
                          {preset.label} · {preset.ms}ms
                        </motion.button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {activeTab === 'glossaries' && (
            <motion.div
              key="glossaries"
              custom={tabDirection}
              variants={pageTransition}
              initial="initial"
              animate="animate"
              exit="exit"
              transition={pageTransition.transition}
            >
              <GlossaryManager />
            </motion.div>
          )}

          {activeTab === 'blacklist' && (
            <motion.div
              key="blacklist"
              custom={tabDirection}
              variants={pageTransition}
              initial="initial"
              animate="animate"
              exit="exit"
              transition={pageTransition.transition}
            >
              <h1 className={layout.heading}>网站黑名单</h1>
              <p className={layout.desc}>
                加入黑名单的网站将自动关闭高亮和悬浮翻译，子域名也会一并跳过。
              </p>

              <div className="m3-card">
                <form
                  className={controls.inputRow}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void addBlacklistDomain();
                  }}
                >
                  <input
                    type="text"
                    className={controls.input}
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
                  <div className={controls.emptyState}>黑名单目前是空的，所有网页默认都会开启局部翻译。</div>
                ) : (
                  <div className={controls.listStack}>
                    <AnimatePresence>
                      {settings.blacklist.map((host) => (
                        <motion.div
                          key={host}
                          layout
                          className={controls.listItem}
                          initial={{ opacity: 0, scale: 0.96 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.94 }}
                          transition={M3_SPRING_EXPRESSIVE}
                        >
                          <span className={controls.listItemText}>{host}</span>
                          <button
                            type="button"
                            className={controls.iconBtn}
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
              custom={tabDirection}
              variants={pageTransition}
              initial="initial"
              animate="animate"
              exit="exit"
              transition={pageTransition.transition}
            >
              <h1 className={layout.heading}>已认识词库</h1>
              <p className={layout.desc}>
                你在悬浮卡片上点过“已认识”的单词和短语会收在这里，不再于网页中标出。
              </p>

              <div className="m3-card">
                <div className={controls.inputRow}>
                  <div className={controls.searchWrap}>
                    <SearchIcon size={18} />
                    <input
                      type="text"
                      className={controls.input}
                      placeholder="搜索已认识的单词或短语"
                      value={knownSearch}
                      onChange={(e) => setKnownSearch(e.target.value)}
                    />
                  </div>
                  {totalKnownCount > 0 && (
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
                  <div className={controls.emptyState}>
                    {totalKnownCount === 0
                      ? '还没有标记过已认识的单词或短语。'
                      : '没有找到匹配的结果。'}
                  </div>
                ) : (
                  <div className={panels.knownGrid}>
                    <AnimatePresence>
                      {filteredKnown.map((item) => (
                        <motion.span
                          key={`${item.kind}-${item.text}`}
                          layout
                          className={panels.knownChip}
                          initial={{ opacity: 0, scale: 0.9 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.85 }}
                          transition={M3_SPRING_EXPRESSIVE}
                        >
                          <span>{item.kind === 'phrase' ? `短语 · ${item.text}` : item.text}</span>
                          <button
                            type="button"
                            className={panels.knownChipRemove}
                            title="恢复高亮"
                            onClick={() => removeKnownItem(item.text, item.kind)}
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
          {activeTab === 'about' && (
            <motion.div
              key="about"
              custom={tabDirection}
              variants={pageTransition}
              initial="initial"
              animate="animate"
              exit="exit"
              transition={pageTransition.transition}
            >
              <h1 className={layout.heading}>关于</h1>
              <p className={layout.desc}>应用信息、数据备份与隐私声明。</p>

              <div className={layout.stack}>
                <div className="m3-card">
                  <div className={about.hero}>
                    <div className={about.heroMain}>
                      <div className={about.heroIcon}>
                        <TranslateIcon size={24} />
                      </div>
                      <div>
                        <div className={about.heroHead}>
                          <span className={layout.cardTitle} style={{ marginBottom: 0 }}>
                            局部翻译
                          </span>
                          <span className={about.version}>v{appVersion}</span>
                        </div>
                        <p className={about.heroText}>
                          纯本地语境词义高亮与悬浮解析，不上传任何网页正文。
                        </p>
                      </div>
                    </div>
                    <div className={about.linksRow}>
                      <motion.a
                        href={REPO_URL}
                        target="_blank"
                        rel="noreferrer"
                        className={about.linkChip}
                        whileHover={{ scale: 1.03 }}
                        whileTap={{ scale: 0.95 }}
                        transition={M3_SPRING_EXPRESSIVE}
                      >
                        <span>GitHub 仓库</span>
                        <OpenExternalIcon size={12} />
                      </motion.a>
                    </div>
                  </div>
                </div>

                <div className="m3-card">
                  <div className={about.backupHeader}>
                    <div className={layout.cardTitle} style={{ marginBottom: 4 }}>
                      数据备份与恢复
                    </div>
                    <div className={layout.cardSub} style={{ marginBottom: 0 }}>
                      当前包含 {totalKnownCount} 条已认识词、{settings.blacklist.length} 个黑名单域名、
                      {glossaryCount} 份自定义词表与全部偏好设置
                    </div>
                  </div>

                  <div className={about.backupRows}>
                    <div className={about.backupRow}>
                      <div className={about.backupRowInfo}>
                        <div className={about.backupRowTitle}>导出完整备份</div>
                        <div className={about.backupRowSub}>
                          将所有设置、词库与自定义词表打包为本地 JSON 文件
                        </div>
                      </div>
                      <div className={about.backupRowControls}>
                        <motion.button
                          type="button"
                          className="m3-btn-filled"
                          whileTap={{ scale: 0.96 }}
                          transition={M3_SPRING_EXPRESSIVE}
                          onClick={() => void handleExportBackup()}
                        >
                          <DownloadIcon size={16} />
                          <span>导出备份</span>
                        </motion.button>
                      </div>
                    </div>

                    <div className={about.backupRow}>
                      <div className={about.backupRowInfo}>
                        <div className={about.backupRowTitle}>从备份文件恢复</div>
                        <div className={about.backupRowSub}>
                          {restoreMode === 'merge'
                            ? '合并模式会保留当前已有词条并与备份去重合并'
                            : '覆盖模式会用备份文件完全替换当前设置与词表'}
                        </div>
                      </div>
                      <div className={about.backupRowControls}>
                        <div className={`m3-segmented ${about.backupModeSwitch}`}>
                          {(
                            [
                              { id: 'merge', label: '合并' },
                              { id: 'overwrite', label: '覆盖' },
                            ] as Array<{ id: BackupRestoreMode; label: string }>
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              className="m3-segmented-btn"
                              data-active={restoreMode === opt.id}
                              onClick={() => setRestoreMode(opt.id)}
                            >
                              {restoreMode === opt.id && (
                                <motion.span
                                  layoutId="options-backup-mode-pill"
                                  className="m3-segmented-pill"
                                  transition={M3_SPRING_EXPRESSIVE}
                                />
                              )}
                              <span>{opt.label}</span>
                            </button>
                          ))}
                        </div>
                        <motion.button
                          type="button"
                          className="m3-btn-tonal"
                          whileTap={{ scale: 0.96 }}
                          transition={M3_SPRING_EXPRESSIVE}
                          onClick={() => backupFileRef.current?.click()}
                        >
                          <UploadIcon size={16} />
                          <span>选择文件</span>
                        </motion.button>
                        <input
                          ref={backupFileRef}
                          type="file"
                          accept=".json"
                          style={{ display: 'none' }}
                          onChange={(e) => void handleImportBackup(e)}
                        />
                      </div>
                    </div>
                  </div>

                  <AnimatePresence initial={false}>
                    {backupNotice && (
                      <motion.div
                        key={backupNotice.text}
                        className={about.foldCollapse}
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0, transition: M3_TRANSITION_EXIT }}
                        transition={M3_SPRING_SPATIAL}
                      >
                        <div
                          className={`${about.backupNotice} ${backupNotice.isError ? about.backupNoticeError : ''}`}
                        >
                          {backupNotice.text}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <div className={`m3-card ${about.foldCard}`}>
                  <motion.button
                    type="button"
                    className={about.foldTrigger}
                    whileTap={{ scale: 0.992 }}
                    transition={M3_SPRING_EXPRESSIVE}
                    onClick={() =>
                      setAboutOpenSection((cur) => (cur === 'privacy' ? 'none' : 'privacy'))
                    }
                  >
                    <div>
                      <div className={about.foldTitle}>隐私政策</div>
                      <div className={about.foldSummary}>
                        核心功能纯本地离线运行，不收集任何浏览记录或个人数据
                      </div>
                    </div>
                    <motion.span
                      className={about.foldChevron}
                      animate={{ rotate: aboutOpenSection === 'privacy' ? 90 : 0 }}
                      transition={M3_SPRING_EXPRESSIVE}
                    >
                      <ChevronRightIcon size={20} />
                    </motion.span>
                  </motion.button>

                  <AnimatePresence initial={false}>
                    {aboutOpenSection === 'privacy' && (
                      <motion.div
                        key="privacy-collapse"
                        className={about.foldCollapse}
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{
                          height: M3_SPRING_SPATIAL,
                          opacity: { duration: 0.2, ease: M3_EASE_DECELERATE },
                        }}
                      >
                        <div className={about.foldBody}>
                          <div className={about.privacyToolbar}>
                            <a
                              href={PRIVACY_URL}
                              target="_blank"
                              rel="noreferrer"
                              className={about.privacyExtLink}
                            >
                              <span>在 GitHub 查看完整文档</span>
                              <OpenExternalIcon size={12} />
                            </a>
                            <div className={`m3-segmented ${about.privacyLangSwitch}`} role="tablist">
                              {(
                                [
                                  { id: 'zh', label: '中文' },
                                  { id: 'en', label: 'English' },
                                ] as Array<{ id: 'zh' | 'en'; label: string }>
                              ).map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  className="m3-segmented-btn"
                                  data-active={privacyLang === opt.id}
                                  onClick={() => setPrivacyLang(opt.id)}
                                >
                                  {privacyLang === opt.id && (
                                    <motion.span
                                      layoutId="options-privacy-lang-pill"
                                      className="m3-segmented-pill"
                                      transition={M3_SPRING_EXPRESSIVE}
                                    />
                                  )}
                                  <span>{opt.label}</span>
                                </button>
                              ))}
                            </div>
                          </div>

                          <AnimatePresence mode="wait" initial={false}>
                            <motion.div
                              key={privacyLang}
                              initial={{ opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: -4 }}
                              transition={{ duration: 0.18, ease: M3_EASE_DECELERATE }}
                            >
                              <p className={about.privacyIntro}>{PRIVACY_SECTIONS[privacyLang].intro}</p>
                              <div className={about.privacyList}>
                                {PRIVACY_SECTIONS[privacyLang].items.map((item, idx) => (
                                  <motion.div
                                    key={item.title}
                                    className={about.privacyItem}
                                    initial={{ opacity: 0, y: 6 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    transition={{
                                      duration: 0.2,
                                      delay: idx * 0.03,
                                      ease: M3_EASE_DECELERATE,
                                    }}
                                  >
                                    <div className={about.privacyItemTitle}>{item.title}</div>
                                    <div className={about.privacyItemBody}>{item.body}</div>
                                  </motion.div>
                                ))}
                              </div>
                            </motion.div>
                          </AnimatePresence>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <div className={`m3-card ${about.foldCard}`}>
                  <motion.button
                    type="button"
                    className={about.foldTrigger}
                    whileTap={{ scale: 0.992 }}
                    transition={M3_SPRING_EXPRESSIVE}
                    onClick={() =>
                      setAboutOpenSection((cur) => (cur === 'credits' ? 'none' : 'credits'))
                    }
                  >
                    <div>
                      <div className={about.foldTitle}>开源致谢</div>
                      <div className={about.foldSummary}>
                        基于 ECDICT、english-phrases、UD_English-EWT 等开源数据与工具构建
                      </div>
                    </div>
                    <motion.span
                      className={about.foldChevron}
                      animate={{ rotate: aboutOpenSection === 'credits' ? 90 : 0 }}
                      transition={M3_SPRING_EXPRESSIVE}
                    >
                      <ChevronRightIcon size={20} />
                    </motion.span>
                  </motion.button>

                  <AnimatePresence initial={false}>
                    {aboutOpenSection === 'credits' && (
                      <motion.div
                        key="credits-collapse"
                        className={about.foldCollapse}
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{
                          height: M3_SPRING_SPATIAL,
                          opacity: { duration: 0.2, ease: M3_EASE_DECELERATE },
                        }}
                      >
                        <div className={about.foldBody}>
                          <div className={about.creditList}>
                            {CORE_CREDITS.map((item, idx) => (
                              <motion.a
                                key={item.name}
                                href={item.url}
                                target="_blank"
                                rel="noreferrer"
                                className={about.creditRow}
                                initial={{ opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                whileHover={{ x: 3 }}
                                whileTap={{ scale: 0.99 }}
                                transition={{
                                  duration: 0.2,
                                  delay: idx * 0.025,
                                  ease: M3_EASE_DECELERATE,
                                }}
                              >
                                <div className={about.creditRowMain}>
                                  <span className={about.creditName}>
                                    <span>{item.name}</span>
                                    <OpenExternalIcon size={12} />
                                  </span>
                                  <span className={about.creditDesc}>{item.desc}</span>
                                </div>
                                <span className={about.creditLicense}>{item.license}</span>
                              </motion.a>
                            ))}
                          </div>

                          <div className={about.creditStackBar}>
                            <span className={about.creditStackLabel}>技术栈</span>
                            <div className={about.creditStackChips}>
                              {STACK_CREDITS.map((item) => (
                                <motion.a
                                  key={item.name}
                                  href={item.url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className={about.creditStackChip}
                                  whileHover={{ scale: 1.05 }}
                                  whileTap={{ scale: 0.95 }}
                                  transition={M3_SPRING_EXPRESSIVE}
                                >
                                  {item.name}
                                </motion.a>
                              ))}
                            </div>
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <div className={layout.dockWrap}>
        <motion.nav
          className={layout.dock}
          initial={{ opacity: 0, y: 24, scale: 0.94 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={M3_SPRING_EXPRESSIVE}
        >
          {navItems.map((item) => (
            <motion.button
              key={item.id}
              type="button"
              title={item.label}
              aria-label={item.label}
              className={layout.dockItem}
              data-active={activeTab === item.id}
              whileHover={{ y: -2, scale: 1.06 }}
              whileTap={{ scale: 0.92 }}
              transition={M3_SPRING_EXPRESSIVE}
              onClick={() => selectTab(item.id)}
            >
              {activeTab === item.id && (
                <motion.span
                  layoutId="options-dock-pill"
                  className={layout.dockPill}
                  transition={M3_SPRING_EXPRESSIVE}
                />
              )}
              {item.icon}
              {typeof item.badge === 'number' && item.badge > 0 && (
                <span className={layout.dockBadge}>
                  {item.badge > 99 ? '99+' : item.badge}
                </span>
              )}
            </motion.button>
          ))}
        </motion.nav>
      </div>
    </div>
  );
}
