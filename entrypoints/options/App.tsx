import { AnimatePresence, motion } from 'motion/react';
import { type ReactNode, useEffect, useState } from 'react';
import { GlossaryManager } from '../../components/GlossaryManager';
import {
  BlockIcon,
  BookIcon,
  CheckCircleIcon,
  InfoIcon,
  ListAltIcon,
  PaletteIcon,
  SparklesIcon,
  TranslateIcon,
} from '../../components/Icons';
import { LlmSettingsPanel } from '../../components/LlmSettingsPanel';
import { GLOSSARY_STORAGE_KEY, loadGlossaries } from '../../lib/glossary';
import { applyM3TokensToElement } from '../../lib/material-you';
import type { DictCountsResponse } from '../../lib/messages';
import { M3_EASE_DECELERATE, M3_SPRING_EXPRESSIVE } from '../../lib/motion';
import { getSettings, onSettingsChanged, updateSettings } from '../../lib/storage';
import { DEFAULT_SETTINGS, type UserSettings } from '../../lib/types';
import about from './styles/about.module.css';
import layout from './styles/layout.module.css';
import { AboutTab } from './tabs/AboutTab';
import { AppearanceTab } from './tabs/AppearanceTab';
import { BlacklistTab } from './tabs/BlacklistTab';
import { KnownTab } from './tabs/KnownTab';
import { VocabTab } from './tabs/VocabTab';

type TabId = 'vocab' | 'glossaries' | 'llm' | 'appearance' | 'blacklist' | 'known' | 'about';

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
  const [primaryHex, setPrimaryHex] = useState('#0B57D0');
  const [glossaryCount, setGlossaryCount] = useState<number>(1);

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
      .catch(() => {});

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

  function patchSettings(patch: Partial<UserSettings>) {
    void updateSettings(patch).then(setSettings);
  }

  const totalKnownCount = settings.knownWords.length + settings.knownPhrases.length;
  const appVersion = browser.runtime.getManifest().version || '0.0.0';

  const navItems: Array<{ id: TabId; label: string; icon: ReactNode; badge?: number }> = [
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
          <motion.div
            key={activeTab}
            custom={tabDirection}
            variants={pageTransition}
            initial="initial"
            animate="animate"
            exit="exit"
            transition={pageTransition.transition}
          >
            {activeTab === 'vocab' && (
              <VocabTab settings={settings} counts={counts} onPatchSettings={patchSettings} />
            )}

            {activeTab === 'glossaries' && <GlossaryManager />}

            {activeTab === 'llm' && (
              <LlmSettingsPanel
                config={settings.llm}
                onChange={(patch) => {
                  const nextLlm = { ...settings.llm, ...patch };
                  setSettings((prev) => ({ ...prev, llm: nextLlm }));
                  void updateSettings({ llm: nextLlm });
                }}
              />
            )}

            {activeTab === 'appearance' && (
              <AppearanceTab
                settings={settings}
                primaryHex={primaryHex}
                onPatchSettings={patchSettings}
              />
            )}

            {activeTab === 'blacklist' && (
              <BlacklistTab blacklist={settings.blacklist} onPatchSettings={patchSettings} />
            )}

            {activeTab === 'known' && (
              <KnownTab
                knownWords={settings.knownWords}
                knownPhrases={settings.knownPhrases}
                onPatchSettings={patchSettings}
              />
            )}

            {activeTab === 'about' && (
              <AboutTab
                appVersion={appVersion}
                totalKnownCount={totalKnownCount}
                blacklistCount={settings.blacklist.length}
                glossaryCount={glossaryCount}
                onBackupImported={(nextSettings, nextGlossaryCount) => {
                  setSettings(nextSettings);
                  setGlossaryCount(nextGlossaryCount);
                }}
              />
            )}
          </motion.div>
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
