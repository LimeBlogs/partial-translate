import { AnimatePresence, motion } from 'motion/react';
import { type ChangeEvent, useEffect, useRef, useState } from 'react';
import {
  AddIcon,
  ArrowBackIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronRightIcon,
  DeleteIcon,
  DownloadIcon,
  RefreshIcon,
  SearchIcon,
  SettingsIcon,
  UploadIcon,
} from './Icons';
import { M3LoadingIndicator } from './M3LoadingIndicator';
import { M3Switch } from './M3Switch';
import {
  GLOSSARY_STORAGE_KEY,
  isProperNounEntry,
  loadGlossaries,
  normalizeGlossaryHost,
  normalizeGlossaryPos,
  normalizeGlossaryTerm,
  parseGlossaryPayload,
  saveGlossaries,
  serializeGlossaryToCsv,
  serializeGlossaryToJson,
} from '../lib/glossary';
import type {
  FetchRemoteGlossaryResponse,
  PeekRemoteGlossaryMetaResponse,
} from '../lib/messages';
import { M3_EASE_DECELERATE, M3_SPRING_EXPRESSIVE } from '../lib/motion';
import type { CustomGlossary, GlossaryKind, GlossaryScope } from '../lib/types';
import controls from '../entrypoints/options/styles/controls.module.css';
import layout from '../entrypoints/options/styles/layout.module.css';
import styles from './GlossaryManager.module.css';

const POS_OPTIONS = [
  { value: '', label: '通用' },
  { value: 'n.', label: 'n.' },
  { value: 'v.', label: 'v.' },
  { value: 'vt.', label: 'vt.' },
  { value: 'vi.', label: 'vi.' },
  { value: 'a.', label: 'a.' },
  { value: 'adv.', label: 'adv.' },
  { value: 'prep.', label: 'prep.' },
  { value: 'conj.', label: 'conj.' },
];

function formatSyncTime(ts?: number): string {
  if (!ts) return '尚未拉取';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function triggerDownload(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function GlossaryManager() {
  const [glossaries, setGlossaries] = useState<CustomGlossary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [createKind, setCreateKind] = useState<GlossaryKind>('remote');
  const [newName, setNewName] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newScope, setNewScope] = useState<GlossaryScope>('global');
  const [newDomainsText, setNewDomainsText] = useState('');
  const [metaStatus, setMetaStatus] = useState<'idle' | 'loading' | 'done'>('idle');
  const [metaPreview, setMetaPreview] = useState<{
    name?: string;
    domains?: string[];
  } | null>(null);
  const nameManualRef = useRef(false);
  const scopeManualRef = useRef(false);
  const peekSeqRef = useRef(0);
  const [showSettings, setShowSettings] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [entryTerm, setEntryTerm] = useState('');
  const [entryPos, setEntryPos] = useState('');
  const [entryMeaning, setEntryMeaning] = useState('');
  const [entrySearch, setEntrySearch] = useState('');
  const [domainInput, setDomainInput] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void loadGlossaries().then(setGlossaries);

    const listener = (
      changes: Record<string, { newValue?: unknown }>,
      areaName: string,
    ) => {
      if (areaName === 'local' && changes[GLOSSARY_STORAGE_KEY]) {
        const next = changes[GLOSSARY_STORAGE_KEY].newValue as CustomGlossary[] | undefined;
        if (Array.isArray(next)) setGlossaries(next);
      }
    };
    browser.storage.onChanged.addListener(listener);
    return () => {
      browser.storage.onChanged.removeListener(listener);
    };
  }, []);

  useEffect(() => {
    if (!showCreate || createKind !== 'remote') {
      peekSeqRef.current += 1;
      setMetaStatus('idle');
      setMetaPreview(null);
      return;
    }

    const cleanUrl = newUrl.trim();
    if (!/^https?:\/\/[^/\s]+\/.+/i.test(cleanUrl)) {
      peekSeqRef.current += 1;
      setMetaStatus('idle');
      setMetaPreview(null);
      return;
    }

    const seq = ++peekSeqRef.current;
    setMetaStatus('loading');
    const timer = window.setTimeout(() => {
      void browser.runtime
        .sendMessage({
          type: 'PEEK_REMOTE_GLOSSARY_META',
          url: cleanUrl,
        })
        .then((raw) => {
          if (seq !== peekSeqRef.current) return;
          const res = raw as PeekRemoteGlossaryMetaResponse | undefined;
          if (!res?.ok || (!res.name && (!res.domains || res.domains.length === 0))) {
            setMetaStatus('idle');
            setMetaPreview(null);
            return;
          }
          setMetaPreview({ name: res.name, domains: res.domains });
          setMetaStatus('done');
          if (res.name && !nameManualRef.current) {
            setNewName(res.name);
          }
          if (res.domains && res.domains.length > 0 && !scopeManualRef.current) {
            setNewScope(res.scope ?? 'domains');
            setNewDomainsText(res.domains.join(', '));
          }
        })
        .catch(() => {
          if (seq !== peekSeqRef.current) return;
          setMetaStatus('idle');
          setMetaPreview(null);
        });
    }, 360);

    return () => window.clearTimeout(timer);
  }, [showCreate, createKind, newUrl]);

  const persist = async (next: CustomGlossary[]) => {
    setGlossaries(next);
    await saveGlossaries(next);
  };

  const showToast = (msg: string) => {
    setStatusMsg(msg);
    window.setTimeout(() => {
      setStatusMsg((cur) => (cur === msg ? null : cur));
    }, 3200);
  };

  const syncRemoteGlossary = async (id: string, url: string) => {
    setSyncingId(id);
    try {
      const res = (await browser.runtime.sendMessage({
        type: 'FETCH_REMOTE_GLOSSARY',
        id,
        url,
      })) as FetchRemoteGlossaryResponse;
      const fresh = await loadGlossaries();
      setGlossaries(fresh);
      if (res.ok) {
        showToast(`拉取成功，共 ${res.entryCount ?? 0} 条词条`);
      } else {
        showToast(res.error ?? '拉取失败');
      }
    } catch {
      showToast('拉取失败，请检查网络连接或地址');
    } finally {
      setSyncingId(null);
    }
  };

  const handleCreateGlossary = async () => {
    const cleanName = newName.trim() || (createKind === 'remote' ? '远程订阅词表' : '新建本地词表');
    const cleanDomains = newDomainsText
      .split(/[,，\s]+/)
      .map(normalizeGlossaryHost)
      .filter(Boolean);

    if (createKind === 'remote') {
      const cleanUrl = newUrl.trim();
      if (!/^https?:\/\//i.test(cleanUrl)) {
        showToast('请输入以 http:// 或 https:// 开头的远程地址');
        return;
      }
      const created: CustomGlossary = {
        id: `remote-${Date.now().toString(36)}`,
        name: cleanName,
        kind: 'remote',
        enabled: true,
        scope: newScope,
        domains: newScope === 'domains' ? cleanDomains : [],
        url: cleanUrl,
        entries: [],
      };
      await persist([created, ...glossaries]);
      setShowCreate(false);
      setNewName('');
      setNewUrl('');
      setNewDomainsText('');
      setNewScope('global');
      setMetaStatus('idle');
      setMetaPreview(null);
      nameManualRef.current = false;
      scopeManualRef.current = false;
      setSelectedId(created.id);
      setShowSettings(false);
      await syncRemoteGlossary(created.id, cleanUrl);
      return;
    }

    const created: CustomGlossary = {
      id: `local-${Date.now().toString(36)}`,
      name: cleanName,
      kind: 'local',
      enabled: true,
      scope: newScope,
      domains: newScope === 'domains' ? cleanDomains : [],
      entries: [],
    };
    await persist([...glossaries, created]);
    setShowCreate(false);
    setNewName('');
    setNewDomainsText('');
    setNewScope('global');
    setSelectedId(created.id);
    setShowSettings(false);
    showToast(`已创建词表「${cleanName}」`);
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseGlossaryPayload(text);
      if (parsed.entries.length === 0) {
        showToast('未从文件中解析到有效词条，请检查 JSON 或 CSV 格式');
        return;
      }
      const importedName = parsed.name || file.name.replace(/\.[^.]+$/, '') || '导入的词表';
      const importedDomains = parsed.domains ?? [];
      const importedScope: GlossaryScope =
        parsed.scope === 'domains' && importedDomains.length > 0 ? 'domains' : 'global';
      const created: CustomGlossary = {
        id: `local-${Date.now().toString(36)}`,
        name: importedName,
        kind: 'local',
        enabled: true,
        scope: importedScope,
        domains: importedScope === 'domains' ? importedDomains : [],
        entries: parsed.entries,
      };
      await persist([...glossaries, created]);
      setSelectedId(created.id);
      setShowSettings(false);
      showToast(`已导入「${importedName}」，共 ${parsed.entries.length} 条`);
    } catch {
      showToast('读取文件失败');
    }
  };

  const moveGlossary = async (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= glossaries.length) return;
    const next = [...glossaries];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(target, 0, moved);
    await persist(next);
  };

  const updateOne = async (id: string, updater: (g: CustomGlossary) => CustomGlossary) => {
    const next = glossaries.map((g) => (g.id === id ? updater(g) : g));
    await persist(next);
  };

  const deleteGlossary = async (id: string) => {
    const next = glossaries.filter((g) => g.id !== id);
    await persist(next);
    if (selectedId === id) {
      setSelectedId(null);
      setShowSettings(false);
    }
  };

  const addEntryToGlossary = async (glossaryId: string) => {
    const cleanTerm = normalizeGlossaryTerm(entryTerm);
    const cleanMeaning = entryMeaning.trim();
    const cleanPos = normalizeGlossaryPos(entryPos) || undefined;
    if (!cleanTerm) return;

    await updateOne(glossaryId, (g) => {
      const lower = cleanTerm.toLowerCase();
      const entries = g.entries.map((item) => ({
        ...item,
        senses: item.senses.map((s) => ({ ...s })),
      }));
      const existing = entries.find(
        (item) => normalizeGlossaryTerm(item.term).toLowerCase() === lower,
      );
      if (!cleanMeaning) {
        if (!existing) {
          entries.unshift({
            term: cleanTerm,
            senses: [],
            ignore: true,
          });
        } else {
          existing.senses = [];
          existing.ignore = true;
        }
        return { ...g, entries };
      }

      if (!existing) {
        entries.unshift({
          term: cleanTerm,
          senses: [{ pos: cleanPos, meaning: cleanMeaning }],
        });
      } else {
        existing.ignore = false;
        const sameIdx = existing.senses.findIndex((s) => (s.pos ?? '') === (cleanPos ?? ''));
        if (sameIdx >= 0) existing.senses.splice(sameIdx, 1);
        existing.senses.unshift({ pos: cleanPos, meaning: cleanMeaning });
      }
      return { ...g, entries };
    });

    setEntryTerm('');
    setEntryMeaning('');
  };

  const removeEntry = async (glossaryId: string, term: string) => {
    const target = term.toLowerCase();
    await updateOne(glossaryId, (g) => ({
      ...g,
      entries: g.entries.filter((e) => e.term.toLowerCase() !== target),
    }));
  };

  const addDomainToGlossary = async (glossaryId: string) => {
    const clean = normalizeGlossaryHost(domainInput);
    if (!clean) return;
    await updateOne(glossaryId, (g) => {
      if (g.domains.includes(clean)) return g;
      return { ...g, domains: [...g.domains, clean] };
    });
    setDomainInput('');
  };

  const removeDomainFromGlossary = async (glossaryId: string, domain: string) => {
    await updateOne(glossaryId, (g) => ({
      ...g,
      domains: g.domains.filter((d) => d !== domain),
    }));
  };

  const selectedGlossary = selectedId
    ? glossaries.find((g) => g.id === selectedId) ?? null
    : null;

  const filteredEntries = selectedGlossary
    ? selectedGlossary.entries.filter((e) => {
      const q = entrySearch.trim().toLowerCase();
      if (!q) return true;
      return (
        e.term.toLowerCase().includes(q) ||
        e.senses.some((s) => s.meaning.toLowerCase().includes(q))
      );
    })
    : [];

  return (
    <div>
      <AnimatePresence mode="wait">
        {!selectedGlossary ? (
          <motion.div
            key="glossary-list-view"
            initial={{ opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -16 }}
            transition={{ duration: 0.2, ease: M3_EASE_DECELERATE }}
          >
            <div className={styles.pageHeader}>
              <div>
                <h1 className={layout.heading}>自定义词表</h1>
                <p className={`${layout.desc} ${styles.headerDesc}`}>
                  越靠上的词表优先级越高，指定网站专属词表优先于全网通用。
                </p>
              </div>
              <div className={styles.headerActions}>
                <motion.button
                  type="button"
                  className="m3-btn-tonal"
                  whileTap={{ scale: 0.96 }}
                  transition={M3_SPRING_EXPRESSIVE}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <UploadIcon size={16} />
                  <span>导入</span>
                </motion.button>
                <motion.button
                  type="button"
                  className="m3-btn-filled"
                  whileTap={{ scale: 0.96 }}
                  transition={M3_SPRING_EXPRESSIVE}
                  onClick={() => setShowCreate((v) => !v)}
                >
                  <AddIcon size={16} />
                  <span>添加词表</span>
                </motion.button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.csv,.tsv,.txt"
                  style={{ display: 'none' }}
                  onChange={(e) => void handleImportFile(e)}
                />
              </div>
            </div>

            {statusMsg && <div className={styles.toast}>{statusMsg}</div>}

            <AnimatePresence>
              {showCreate && (
                <motion.div
                  className={`m3-card ${styles.createCard}`}
                  initial={{ opacity: 0, y: -8, scale: 0.985 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, scale: 0.985 }}
                  transition={M3_SPRING_EXPRESSIVE}
                >
                  <div className={styles.createHead}>
                    <span className="m3-card-title" style={{ marginBottom: 0 }}>
                      添加词表
                    </span>
                    <div className={`m3-segmented ${styles.segment}`}>
                      {(
                        [
                          { id: 'remote', label: '远程订阅' },
                          { id: 'local', label: '本地词表' },
                        ] as Array<{ id: GlossaryKind; label: string }>
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className="m3-segmented-btn"
                          data-active={createKind === opt.id}
                          onClick={() => setCreateKind(opt.id)}
                        >
                          {createKind === opt.id && (
                            <motion.span
                              layoutId="glossary-create-kind-pill"
                              className="m3-segmented-pill"
                              transition={M3_SPRING_EXPRESSIVE}
                            />
                          )}
                          <span>{opt.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className={styles.formGrid}>
                    {createKind === 'remote' && (
                      <input
                        type="url"
                        className={controls.input}
                        placeholder="远程地址，支持 JSON 或 CSV，例如 https://example.com/glossary.json"
                        value={newUrl}
                        onChange={(e) => setNewUrl(e.target.value)}
                      />
                    )}
                    <AnimatePresence initial={false}>
                      {createKind === 'remote' && (metaStatus === 'loading' || metaStatus === 'done') && (
                        <motion.div
                          key={metaStatus === 'loading' ? 'peek-loading' : 'peek-done'}
                          className={styles.metaPreviewBar}
                          initial={{ opacity: 0, y: -6, scale: 0.985 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: -6, scale: 0.985 }}
                          transition={M3_SPRING_EXPRESSIVE}
                        >
                          {metaStatus === 'loading' ? (
                            <div className={styles.metaLoadingRow}>
                              <M3LoadingIndicator size={28} />
                              <span className={styles.metaLoadingText}>
                                正在读取远程词表名称与适用网站...
                              </span>
                            </div>
                          ) : (
                            <div className={styles.metaResultRow}>
                              <span className={styles.metaBadge}>已识别</span>
                              {metaPreview?.name && (
                                <span className={styles.metaName}>{metaPreview.name}</span>
                              )}
                              {metaPreview?.domains && metaPreview.domains.length > 0 && (
                                <div className={styles.metaDomains}>
                                  {metaPreview.domains.map((d) => (
                                    <span key={d} className={styles.metaDomainChip}>
                                      {d}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </motion.div>
                      )}
                    </AnimatePresence>
                    <input
                      type="text"
                      className={controls.input}
                      placeholder={
                        createKind === 'remote'
                          ? '词表名称，留空将自动读取远程词表名称'
                          : '词表名称，例如 我的专业词表'
                      }
                      value={newName}
                      onChange={(e) => {
                        const val = e.target.value;
                        nameManualRef.current = val.trim().length > 0;
                        setNewName(val);
                      }}
                    />
                    <div className={styles.fieldRow}>
                      <span className={styles.fieldLabel}>生效范围</span>
                      <div className={`m3-segmented ${styles.segment}`}>
                        {(
                          [
                            { id: 'global', label: '全网通用' },
                            { id: 'domains', label: '仅指定网站' },
                          ] as Array<{ id: GlossaryScope; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            className="m3-segmented-btn"
                            data-active={newScope === opt.id}
                            onClick={() => {
                              scopeManualRef.current = true;
                              setNewScope(opt.id);
                            }}
                          >
                            {newScope === opt.id && (
                              <motion.span
                                layoutId="glossary-create-scope-pill"
                                className="m3-segmented-pill"
                                transition={M3_SPRING_EXPRESSIVE}
                              />
                            )}
                            <span>{opt.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                    {newScope === 'domains' && (
                      <input
                        type="text"
                        className={controls.input}
                        placeholder="输入域名，多个用逗号分隔，例如 github.com, arxiv.org"
                        value={newDomainsText}
                        onChange={(e) => {
                          scopeManualRef.current = e.target.value.trim().length > 0;
                          setNewDomainsText(e.target.value);
                        }}
                      />
                    )}
                    <div className={styles.formActions}>
                      <button
                        type="button"
                        className="m3-btn-tonal"
                        onClick={() => {
                          setShowCreate(false);
                          nameManualRef.current = false;
                          scopeManualRef.current = false;
                        }}
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        className="m3-btn-filled"
                        onClick={() => void handleCreateGlossary()}
                      >
                        {createKind === 'remote' ? '添加并拉取' : '创建词表'}
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {glossaries.length === 0 ? (
              <div className="m3-card">
                <div className={controls.emptyState}>
                  还没有自定义词表，点击右上角「添加词表」或「导入」即可开始。
                </div>
              </div>
            ) : (
              <div className={styles.list}>
                {glossaries.map((glossary, index) => {
                  const isSyncing = syncingId === glossary.id;
                  return (
                    <motion.div
                      key={glossary.id}
                      layout
                      className={`m3-card ${styles.summaryCard}`}
                      transition={M3_SPRING_EXPRESSIVE}
                    >
                      <div className={styles.itemHead}>
                        {glossaries.length > 1 && (
                          <div className={styles.priorityCol}>
                            <span className={styles.rank}>#{index + 1}</span>
                            <div className={styles.moveBtns}>
                              <button
                                type="button"
                                className={styles.iconBtnSm}
                                title="提高优先级"
                                disabled={index === 0}
                                onClick={() => void moveGlossary(index, -1)}
                              >
                                <ArrowUpIcon size={15} />
                              </button>
                              <button
                                type="button"
                                className={styles.iconBtnSm}
                                title="降低优先级"
                                disabled={index === glossaries.length - 1}
                                onClick={() => void moveGlossary(index, 1)}
                              >
                                <ArrowDownIcon size={15} />
                              </button>
                            </div>
                          </div>
                        )}

                        <button
                          type="button"
                          className={styles.summaryBtn}
                          onClick={() => {
                            setSelectedId(glossary.id);
                            setShowSettings(false);
                            setEntrySearch('');
                          }}
                        >
                          <div className={styles.titleRow}>
                            <span className={styles.itemName}>{glossary.name}</span>
                            <span
                              className={`${styles.kindPill} ${glossary.kind === 'remote' ? styles.kindRemote : styles.kindLocal}`}
                            >
                              {glossary.kind === 'remote' ? '远程订阅' : '本地'}
                            </span>
                            <span className={styles.scopePill}>
                              {glossary.scope === 'global'
                                ? '全网'
                                : glossary.domains.length > 0
                                  ? `${glossary.domains.length} 个网站`
                                  : '未设网站'}
                            </span>
                          </div>
                          <div className={styles.itemMeta}>
                            <span>{glossary.entries.length} 条词条</span>
                            {glossary.kind === 'remote' && (
                              <span>上次拉取 {formatSyncTime(glossary.lastSyncedAt)}</span>
                            )}
                            {glossary.lastError && (
                              <span className={styles.errorText}>{glossary.lastError}</span>
                            )}
                          </div>
                        </button>

                        <div className={styles.itemActions}>
                          {glossary.kind === 'remote' && glossary.url && (
                            <button
                              type="button"
                              className={styles.actionBtn}
                              title="立即拉取"
                              disabled={isSyncing}
                              onClick={() => void syncRemoteGlossary(glossary.id, glossary.url!)}
                            >
                              <RefreshIcon
                                size={17}
                                className={isSyncing ? styles.spinIcon : undefined}
                              />
                            </button>
                          )}
                          <M3Switch
                            checked={glossary.enabled}
                            onChange={(checked) =>
                              void updateOne(glossary.id, (g) => ({ ...g, enabled: checked }))
                            }
                          />
                          <button
                            type="button"
                            className={styles.actionBtn}
                            title="进入词表"
                            onClick={() => {
                              setSelectedId(glossary.id);
                              setShowSettings(false);
                              setEntrySearch('');
                            }}
                          >
                            <ChevronRightIcon size={20} />
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            )}
          </motion.div>
        ) : (
          <motion.div
            key={`glossary-detail-${selectedGlossary.id}`}
            initial={{ opacity: 0, x: 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 18 }}
            transition={{ duration: 0.2, ease: M3_EASE_DECELERATE }}
          >
            <div className={styles.detailTopbar}>
              <button
                type="button"
                className={styles.backBtn}
                onClick={() => {
                  setSelectedId(null);
                  setShowSettings(false);
                  setEntrySearch('');
                }}
              >
                <ArrowBackIcon size={17} />
                <span>返回词表列表</span>
              </button>
              <button
                type="button"
                className={`m3-btn-tonal ${showSettings ? styles.btnActive : ''}`}
                onClick={() => setShowSettings((v) => !v)}
              >
                <SettingsIcon size={15} />
                <span>词表设置</span>
              </button>
            </div>

            <div className={styles.detailHero}>
              <div>
                <div className={styles.detailTitleRow}>
                  <h1 className={layout.heading} style={{ marginBottom: 0 }}>
                    {selectedGlossary.name}
                  </h1>
                  <span
                    className={`${styles.kindPill} ${selectedGlossary.kind === 'remote' ? styles.kindRemote : styles.kindLocal}`}
                  >
                    {selectedGlossary.kind === 'remote' ? '远程订阅' : '本地词表'}
                  </span>
                  <span className={styles.scopePill}>
                    {selectedGlossary.scope === 'global'
                      ? '全网通用'
                      : selectedGlossary.domains.length > 0
                        ? `限定 ${selectedGlossary.domains.length} 个网站`
                        : '未设网站'}
                  </span>
                </div>
                <p className={layout.desc} style={{ marginTop: 6, marginBottom: 0 }}>
                  共 {selectedGlossary.entries.length} 条词条
                  {selectedGlossary.kind === 'remote'
                    ? ` · 上次拉取 ${formatSyncTime(selectedGlossary.lastSyncedAt)}`
                    : ''}
                </p>
              </div>
              <M3Switch
                checked={selectedGlossary.enabled}
                onChange={(checked) =>
                  void updateOne(selectedGlossary.id, (g) => ({ ...g, enabled: checked }))
                }
              />
            </div>

            {statusMsg && <div className={styles.toast}>{statusMsg}</div>}

            <AnimatePresence>
              {showSettings && (
                <motion.div
                  className={`m3-card ${styles.settingsCard}`}
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={M3_SPRING_EXPRESSIVE}
                >
                  <div className="m3-card-title">词表设置</div>
                  <div className={styles.formGrid}>
                    <div className={styles.fieldRow}>
                      <span className={styles.fieldLabel}>名称</span>
                      <input
                        type="text"
                        className={controls.input}
                        value={selectedGlossary.name}
                        placeholder="词表名称"
                        onChange={(e) =>
                          void updateOne(selectedGlossary.id, (g) => ({
                            ...g,
                            name: e.target.value,
                          }))
                        }
                      />
                    </div>

                    <div className={styles.fieldRow}>
                      <span className={styles.fieldLabel}>生效范围</span>
                      <div className={`m3-segmented ${styles.segment}`}>
                        {(
                          [
                            { id: 'global', label: '全网通用' },
                            { id: 'domains', label: '仅指定网站' },
                          ] as Array<{ id: GlossaryScope; label: string }>
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            className="m3-segmented-btn"
                            data-active={selectedGlossary.scope === opt.id}
                            onClick={() =>
                              void updateOne(selectedGlossary.id, (g) => ({
                                ...g,
                                scope: opt.id,
                              }))
                            }
                          >
                            {selectedGlossary.scope === opt.id && (
                              <motion.span
                                layoutId={`glossary-detail-scope-${selectedGlossary.id}`}
                                className="m3-segmented-pill"
                                transition={M3_SPRING_EXPRESSIVE}
                              />
                            )}
                            <span>{opt.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {selectedGlossary.scope === 'domains' && (
                      <div className={styles.domainsBox}>
                        <form
                          className={controls.inputRow}
                          onSubmit={(e) => {
                            e.preventDefault();
                            void addDomainToGlossary(selectedGlossary.id);
                          }}
                        >
                          <input
                            type="text"
                            className={controls.input}
                            placeholder="添加生效域名，例如 arxiv.org"
                            value={domainInput}
                            onChange={(e) => setDomainInput(e.target.value)}
                          />
                          <button type="submit" className="m3-btn-tonal">
                            添加域名
                          </button>
                        </form>
                        {selectedGlossary.domains.length > 0 && (
                          <div className={styles.domainChips}>
                            {selectedGlossary.domains.map((d) => (
                              <span key={d} className={styles.domainChip}>
                                {d}
                                <button
                                  type="button"
                                  onClick={() =>
                                    void removeDomainFromGlossary(selectedGlossary.id, d)
                                  }
                                >
                                  ×
                                </button>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div className={styles.settingsFooter}>
                      <div className={styles.exportBtns}>
                        <button
                          type="button"
                          className="m3-btn-tonal"
                          onClick={() =>
                            triggerDownload(
                              `${selectedGlossary.name}.json`,
                              serializeGlossaryToJson(selectedGlossary),
                              'application/json',
                            )
                          }
                        >
                          <DownloadIcon size={14} />
                          <span>导出 JSON</span>
                        </button>
                        <button
                          type="button"
                          className="m3-btn-tonal"
                          onClick={() =>
                            triggerDownload(
                              `${selectedGlossary.name}.csv`,
                              serializeGlossaryToCsv(selectedGlossary),
                              'text/csv;charset=utf-8',
                            )
                          }
                        >
                          <DownloadIcon size={14} />
                          <span>导出 CSV</span>
                        </button>
                      </div>
                      <button
                        type="button"
                        className={styles.dangerBtn}
                        onClick={() => void deleteGlossary(selectedGlossary.id)}
                      >
                        <DeleteIcon size={15} />
                        <span>删除词表</span>
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {selectedGlossary.kind === 'remote' ? (
              <div className="m3-card">
                <div className="m3-card-title">订阅地址</div>
                <div className={controls.inputRow}>
                  <input
                    type="url"
                    className={controls.input}
                    value={selectedGlossary.url ?? ''}
                    placeholder="远程词表 URL，支持 JSON 或 CSV"
                    onChange={(e) =>
                      void updateOne(selectedGlossary.id, (g) => ({
                        ...g,
                        url: e.target.value,
                      }))
                    }
                  />
                  <button
                    type="button"
                    className="m3-btn-filled"
                    disabled={syncingId === selectedGlossary.id || !selectedGlossary.url?.trim()}
                    onClick={() =>
                      void syncRemoteGlossary(selectedGlossary.id, selectedGlossary.url ?? '')
                    }
                  >
                    <RefreshIcon
                      size={15}
                      className={syncingId === selectedGlossary.id ? styles.spinIcon : undefined}
                    />
                    <span>{syncingId === selectedGlossary.id ? '拉取中' : '立即拉取'}</span>
                  </button>
                </div>
                {selectedGlossary.lastError && (
                  <div className={styles.errorBanner}>{selectedGlossary.lastError}</div>
                )}
              </div>
            ) : (
              <div className="m3-card">
                <div className="m3-card-title">新增词条</div>
                <form
                  className={styles.addEntryRow}
                  onSubmit={(e) => {
                    e.preventDefault();
                    void addEntryToGlossary(selectedGlossary.id);
                  }}
                >
                  <input
                    type="text"
                    className={`${controls.input} ${styles.termInput}`}
                    placeholder="单词或短语"
                    value={entryTerm}
                    onChange={(e) => setEntryTerm(e.target.value)}
                  />
                  <select
                    className={controls.select}
                    value={entryPos}
                    onChange={(e) => setEntryPos(e.target.value)}
                  >
                    {POS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    className={controls.input}
                    placeholder="中文释义，留空即为专有名词不翻译"
                    value={entryMeaning}
                    onChange={(e) => setEntryMeaning(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="m3-btn-filled"
                    disabled={!entryTerm.trim()}
                  >
                    {entryMeaning.trim() ? '添加' : '设为专有名词'}
                  </button>
                </form>
              </div>
            )}

            <div className="m3-card">
              <div className={styles.entriesHeader}>
                <div className={controls.searchWrap}>
                  <SearchIcon size={17} />
                  <input
                    type="text"
                    className={controls.input}
                    placeholder="搜索词条或释义"
                    value={entrySearch}
                    onChange={(e) => setEntrySearch(e.target.value)}
                  />
                </div>
              </div>

              {filteredEntries.length === 0 ? (
                <div className={controls.emptyState}>
                  {selectedGlossary.entries.length === 0
                    ? selectedGlossary.kind === 'remote'
                      ? '尚未拉取到词条，点击上方「立即拉取」同步远程内容。'
                      : '词表还是空的，可以在上方直接添加，或在网页词卡上点编辑按钮存入。'
                    : '没有找到匹配的词条。'}
                </div>
              ) : (
                <div className={styles.entriesList}>
                  {filteredEntries.slice(0, 120).map((entry) => (
                    <div key={entry.term} className={styles.entryRow}>
                      <div className={styles.entryMain}>
                        <span className={styles.entryTerm}>{entry.term}</span>
                        {isProperNounEntry(entry) ? (
                          <span className={styles.properPill}>专有名词 · 不翻译</span>
                        ) : (
                          <div className={styles.entrySenses}>
                            {entry.senses.map((s, idx) => (
                              <span key={`${s.pos ?? ''}-${idx}`} className={styles.senseItem}>
                                {s.pos && <em className={styles.sensePos}>{s.pos}</em>}
                                <span>{s.meaning}</span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      {selectedGlossary.kind === 'local' && (
                        <button
                          type="button"
                          className={styles.iconBtnSm}
                          title="删除词条"
                          onClick={() => void removeEntry(selectedGlossary.id, entry.term)}
                        >
                          <DeleteIcon size={15} />
                        </button>
                      )}
                    </div>
                  ))}
                  {filteredEntries.length > 120 && (
                    <div className={styles.moreHint}>
                      仅展示前 120 条，共 {filteredEntries.length} 条，可用搜索框快速定位。
                    </div>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
