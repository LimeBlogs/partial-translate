import { AnimatePresence, motion } from 'motion/react';
import { type ChangeEvent, useRef, useState } from 'react';
import {
  ChevronRightIcon,
  DownloadIcon,
  OpenExternalIcon,
  TranslateIcon,
  UploadIcon,
} from '../../../components/Icons';
import {
  exportFullBackup,
  importFullBackup,
  type BackupRestoreMode,
} from '../../../lib/backup';
import {
  M3_EASE_DECELERATE,
  M3_SPRING_EXPRESSIVE,
  M3_SPRING_SPATIAL,
  M3_TRANSITION_EXIT,
} from '../../../lib/motion';
import type { UserSettings } from '../../../lib/types';
import about from '../styles/about.module.css';
import layout from '../styles/layout.module.css';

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

interface AboutTabProps {
  appVersion: string;
  totalKnownCount: number;
  blacklistCount: number;
  glossaryCount: number;
  onBackupImported: (settings: UserSettings, glossaryCount: number) => void;
}

export function AboutTab({
  appVersion,
  totalKnownCount,
  blacklistCount,
  glossaryCount,
  onBackupImported,
}: AboutTabProps) {
  const [privacyLang, setPrivacyLang] = useState<'zh' | 'en'>('zh');
  const [aboutOpenSection, setAboutOpenSection] = useState<'none' | 'privacy' | 'credits'>('none');
  const [restoreMode, setRestoreMode] = useState<BackupRestoreMode>('merge');
  const [backupNotice, setBackupNotice] = useState<{ text: string; isError?: boolean } | null>(
    null,
  );
  const backupFileRef = useRef<HTMLInputElement | null>(null);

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
      onBackupImported(res.settings, res.glossaries.length);
      setBackupNotice({ text: res.summary });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '导入备份失败';
      setBackupNotice({ text: msg, isError: true });
    }
  }

  return (
    <>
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
              当前包含 {totalKnownCount} 条已认识词、{blacklistCount} 个黑名单域名、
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
    </>
  );
}
