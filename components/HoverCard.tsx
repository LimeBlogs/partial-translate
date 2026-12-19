import { AnimatePresence, motion } from 'motion/react';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import {
  M3_EASE_DECELERATE,
  M3_SPRING_EXPRESSIVE,
  M3_SPRING_SPATIAL,
  M3_TRANSITION_EXIT,
} from '../lib/motion';
import type { GlossaryScope, LookupResult } from '../lib/types';
import { CheckCircleIcon, CloseIcon, EditIcon, SparklesIcon } from './Icons';

export interface AnchorRect {
  left: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

interface HoverCardProps {
  visible: boolean;
  loading: boolean;
  anchor: AnchorRect | null;
  result: LookupResult | null;
  themeVars: Record<string, string>;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onMarkKnown: (id: string, kind: 'word' | 'phrase') => void;
  onSaveCustomMeaning?: (payload: {
    term: string;
    pos?: string;
    meaning: string;
    scope: GlossaryScope;
  }) => Promise<void>;
}

export const HOVER_CARD_CSS = `
  :host {
    position: fixed;
    inset: 0;
    pointer-events: none;
    z-index: 2147483647;
    font-family: 'Segoe UI', 'Microsoft YaHei UI', 'Microsoft YaHei', 'PingFang SC', 'Noto Sans SC', system-ui, sans-serif;
    line-height: 1.4;
    font-size: 13px;
    text-align: left;
    direction: ltr;
  }

  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }

  .pt-card {
    position: fixed;
    pointer-events: auto;
    width: 264px;
    max-width: calc(100vw - 20px);
    border-radius: 20px;
    background: var(--md-sys-color-surface-container-low);
    color: var(--md-sys-color-on-surface);
    border: 1px solid var(--md-sys-color-outline-variant);
    box-shadow:
      0 2px 6px rgba(0, 0, 0, 0.10),
      0 8px 24px rgba(0, 0, 0, 0.14);
    padding: 12px 13px;
    overflow: hidden;
    font-family: 'Segoe UI', 'Microsoft YaHei UI', 'Microsoft YaHei', 'PingFang SC', 'Noto Sans SC', system-ui, sans-serif;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
    text-rendering: optimizeLegibility;
    transition: background-color 220ms cubic-bezier(0.2, 0, 0, 1), border-color 220ms cubic-bezier(0.2, 0, 0, 1);
  }

  .pt-header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 7px;
  }

  .pt-word-block {
    min-width: 0;
    flex: 1;
  }

  .pt-word-row {
    display: flex;
    align-items: baseline;
    gap: 6px;
    flex-wrap: wrap;
  }

  .pt-word {
    font-size: 16px;
    font-weight: 700;
    letter-spacing: -0.01em;
    color: var(--md-sys-color-on-surface);
    line-height: 1.25;
  }

  .pt-lemma {
    font-size: 10.5px;
    font-weight: 600;
    color: var(--md-sys-color-on-surface-variant);
    background: var(--md-sys-color-surface-container-highest);
    padding: 1px 6px;
    border-radius: 999px;
  }

  .pt-phonetic {
    margin-top: 2px;
    font-size: 12px;
    letter-spacing: 0.02em;
    color: var(--md-sys-color-on-surface-variant);
    font-family: 'Segoe UI', 'Arial', 'Noto Sans', 'Microsoft YaHei UI', sans-serif;
  }

  .pt-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    margin-bottom: 8px;
  }

  .pt-chip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 2.5px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    line-height: 1.25;
    background: var(--md-sys-color-secondary-container);
    color: var(--md-sys-color-on-secondary-container);
  }

  .pt-chip-tertiary {
    background: var(--md-sys-color-surface-container-high);
    color: var(--md-sys-color-on-surface-variant);
  }

  .pt-chip-inflection {
    background: var(--md-sys-color-tertiary-container);
    color: var(--md-sys-color-on-tertiary-container);
  }

  .pt-edit-btn {
    flex-shrink: 0;
    width: 26px;
    height: 26px;
    border-radius: 999px;
    border: none;
    background: var(--md-sys-color-surface-container-high);
    color: var(--md-sys-color-on-surface-variant);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: background-color 160ms ease, color 160ms ease;
  }

  .pt-edit-btn:hover,
  .pt-edit-btn.active {
    background: var(--md-sys-color-secondary-container);
    color: var(--md-sys-color-on-secondary-container);
  }

  .pt-quick-edit {
    margin-bottom: 8px;
    padding: 9px 10px;
    border-radius: 14px;
    background: var(--md-sys-color-surface-container-high);
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .pt-quick-edit-row {
    display: flex;
    gap: 6px;
    align-items: center;
  }

  .pt-quick-input,
  .pt-quick-select {
    border: 1px solid var(--md-sys-color-outline-variant);
    border-radius: 10px;
    background: var(--md-sys-color-surface);
    color: var(--md-sys-color-on-surface);
    font-size: 12px;
    font-family: inherit;
    padding: 5px 8px;
    outline: none;
  }

  .pt-quick-input {
    flex: 1;
    min-width: 0;
  }

  .pt-quick-input:focus,
  .pt-quick-select:focus {
    border-color: var(--md-sys-color-primary);
  }

  .pt-quick-scope {
    display: inline-flex;
    background: var(--md-sys-color-surface-container-highest);
    border-radius: 999px;
    padding: 2px;
    gap: 2px;
  }

  .pt-quick-scope-btn {
    border: none;
    background: transparent;
    color: var(--md-sys-color-on-surface-variant);
    font-size: 10.5px;
    font-weight: 600;
    font-family: inherit;
    padding: 3px 8px;
    border-radius: 999px;
    cursor: pointer;
  }

  .pt-quick-scope-btn.active {
    background: var(--md-sys-color-primary);
    color: var(--md-sys-color-on-primary);
  }

  .pt-quick-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .pt-quick-save-btn {
    border: none;
    border-radius: 999px;
    padding: 4px 11px;
    font-size: 11px;
    font-weight: 600;
    font-family: inherit;
    background: var(--md-sys-color-primary);
    color: var(--md-sys-color-on-primary);
    cursor: pointer;
  }

  .pt-quick-save-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .pt-senses {
    display: flex;
    flex-direction: column;
    gap: 5px;
    max-height: 176px;
    overflow-y: auto;
    padding-right: 2px;
  }

  .pt-senses::-webkit-scrollbar {
    width: 3px;
  }

  .pt-senses::-webkit-scrollbar-thumb {
    background: var(--md-sys-color-outline-variant);
    border-radius: 999px;
  }

  .pt-sense-best {
    background: var(--md-sys-color-primary-container);
    color: var(--md-sys-color-on-primary-container);
    border-radius: 13px;
    padding: 8px 10px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .pt-best-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    font-weight: 600;
    opacity: 0.9;
  }

  .pt-sense-line {
    display: flex;
    align-items: baseline;
    gap: 6px;
    font-size: 12px;
    line-height: 1.45;
  }

  .pt-sense-best .pt-sense-line {
    font-size: 13px;
    font-weight: 600;
  }

  .pt-pos-tag {
    flex-shrink: 0;
    font-size: 11px;
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 6px;
    background: var(--md-sys-color-surface-container-highest);
    color: var(--md-sys-color-on-surface-variant);
  }

  .pt-sense-best .pt-pos-tag {
    background: var(--md-sys-color-primary);
    color: var(--md-sys-color-on-primary);
  }

  .pt-domain-pill {
    flex-shrink: 0;
    font-size: 11px;
    font-weight: 600;
    padding: 1px 6px;
    border-radius: 6px;
    background: var(--md-sys-color-primary);
    color: var(--md-sys-color-on-primary);
  }

  .pt-sense-other {
    padding: 5px 8px;
    border-radius: 10px;
    background: var(--md-sys-color-surface-container);
    color: var(--md-sys-color-on-surface);
  }

  .pt-sense-other .pt-domain-pill {
    background: var(--md-sys-color-secondary-container);
    color: var(--md-sys-color-on-secondary-container);
  }

  .pt-example {
    margin-top: 5px;
    padding-top: 5px;
    border-top: 1px solid rgba(0, 0, 0, 0.08);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .pt-example-en {
    font-size: 11px;
    line-height: 1.4;
    opacity: 0.92;
  }

  .pt-example-cn {
    font-size: 11px;
    line-height: 1.4;
    opacity: 0.78;
  }

  .pt-inner-section {
    margin-top: 8px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .pt-inner-title {
    font-size: 10.5px;
    font-weight: 700;
    color: var(--md-sys-color-on-surface-variant);
    padding-left: 2px;
  }

  .pt-inner-row {
    padding: 5px 8px;
    border-radius: 10px;
    background: var(--md-sys-color-surface-container);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .pt-inner-head {
    display: flex;
    align-items: baseline;
    gap: 5px;
    flex-wrap: wrap;
  }

  .pt-inner-word {
    font-size: 12px;
    font-weight: 700;
    color: var(--md-sys-color-on-surface);
  }

  .pt-inner-phonetic {
    font-size: 10.5px;
    color: var(--md-sys-color-on-surface-variant);
  }

  .pt-inner-meaning {
    font-size: 11.5px;
    color: var(--md-sys-color-on-surface-variant);
    line-height: 1.4;
  }

  .pt-root-box {
    margin-top: 8px;
    padding: 6px 9px;
    border-radius: 11px;
    background: var(--md-sys-color-surface-container);
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .pt-root-head {
    display: flex;
    align-items: baseline;
    gap: 5px;
    flex-wrap: wrap;
  }

  .pt-root-label {
    font-size: 10px;
    font-weight: 700;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--md-sys-color-secondary-container);
    color: var(--md-sys-color-on-secondary-container);
  }

  .pt-root-word {
    font-size: 12px;
    font-weight: 700;
    color: var(--md-sys-color-on-surface);
  }

  .pt-root-phonetic {
    font-size: 10.5px;
    color: var(--md-sys-color-on-surface-variant);
  }

  .pt-root-meaning {
    font-size: 11.5px;
    color: var(--md-sys-color-on-surface-variant);
    line-height: 1.4;
  }

  .pt-footer {
    margin-top: 9px;
    padding-top: 8px;
    border-top: 1px solid var(--md-sys-color-outline-variant);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .pt-exam-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .pt-exam-tag {
    font-size: 9.5px;
    font-weight: 700;
    text-transform: uppercase;
    padding: 1.5px 6px;
    border-radius: 999px;
    background: var(--md-sys-color-surface-container-highest);
    color: var(--md-sys-color-on-surface-variant);
  }

  .pt-known-btn {
    border: none;
    outline: none;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 5px 11px;
    border-radius: 999px;
    font-size: 11.5px;
    font-weight: 600;
    font-family: inherit;
    background: var(--md-sys-color-secondary-container);
    color: var(--md-sys-color-on-secondary-container);
    transition: filter 160ms cubic-bezier(0.2, 0, 0, 1);
    flex-shrink: 0;
  }

  .pt-known-btn:hover {
    filter: brightness(0.95);
  }

  .pt-loading {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 2px 0;
  }

  .pt-skeleton {
    border-radius: 9px;
    background: var(--md-sys-color-surface-container-highest);
    height: 13px;
    animation: pt-pulse 1.1s ease-in-out infinite;
  }

  .pt-skeleton-lg {
    height: 42px;
    border-radius: 13px;
  }

  @keyframes pt-pulse {
    0%, 100% { opacity: 0.45; }
    50% { opacity: 0.9; }
  }
`;

const QUICK_POS_OPTIONS = [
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

export function HoverCard({
  visible,
  loading,
  anchor,
  result,
  themeVars,
  onMouseEnter,
  onMouseLeave,
  onMarkKnown,
  onSaveCustomMeaning,
}: HoverCardProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [editing, setEditing] = useState(false);
  const [editMeaning, setEditMeaning] = useState('');
  const [editPos, setEditPos] = useState('');
  const [editScope, setEditScope] = useState<GlossaryScope>('global');
  const [saving, setSaving] = useState(false);
  const [coords, setCoords] = useState<{ left: number; top: number; above: boolean }>({
    left: 12,
    top: 12,
    above: false,
  });

  useEffect(() => {
    setEditing(false);
    setSaving(false);
  }, [result, visible]);

  const openEditor = () => {
    if (!result) return;
    if (editing) {
      setEditing(false);
      return;
    }
    if (result.kind === 'word') {
      const topCustom = result.senses.find((s) => s.glossaryName);
      setEditMeaning(topCustom?.meaning ?? '');
      setEditPos(topCustom && topCustom.posLabel !== '词表' ? topCustom.posLabel : '');
    } else {
      const topCustom = result.translations.find((t) => t.glossaryName);
      setEditMeaning(topCustom?.meaning ?? '');
      setEditPos('');
    }
    setEditScope('global');
    setEditing(true);
  };

  const handleSaveEdit = async () => {
    if (!result || !onSaveCustomMeaning) return;
    const clean = editMeaning.trim();
    if (!clean) return;
    setSaving(true);
    try {
      const term = result.kind === 'word' ? result.word : result.matchedText;
      await onSaveCustomMeaning({
        term,
        pos: result.kind === 'word' ? editPos || undefined : undefined,
        meaning: clean,
        scope: editScope,
      });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!anchor) return;
    const cardWidth = 264;
    const cardHeight = cardRef.current?.offsetHeight ?? 186;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 10;

    let left = anchor.left + anchor.width / 2 - cardWidth / 2;
    left = Math.max(margin, Math.min(vw - cardWidth - margin, left));

    const spaceBelow = vh - anchor.bottom - margin;
    const above = spaceBelow < cardHeight && anchor.top > cardHeight + margin;
    const top = above
      ? Math.max(margin, anchor.top - cardHeight - 8)
      : Math.min(vh - cardHeight - margin, anchor.bottom + 8);

    setCoords({ left, top, above });
  }, [anchor, result, loading, editing]);

  return (
    <div style={themeVars as CSSProperties}>
      <AnimatePresence>
        {visible && anchor && (
          <motion.div
            ref={cardRef}
            className="pt-card"
            onMouseEnter={onMouseEnter}
            onMouseLeave={() => {
              if (!editing) onMouseLeave();
            }}
          initial={{
            opacity: 0,
            scale: 0.92,
            y: coords.above ? 6 : -6,
            left: coords.left,
            top: coords.top,
          }}
          animate={{
            opacity: 1,
            scale: 1,
            y: 0,
            left: coords.left,
            top: coords.top,
          }}
          exit={{
            opacity: 0,
            scale: 0.94,
            y: coords.above ? 5 : -5,
            transition: M3_TRANSITION_EXIT,
          }}
          transition={M3_SPRING_SPATIAL}
        >
          {loading || !result ? (
            <div className="pt-loading">
              <div className="pt-skeleton" style={{ width: '46%', height: 17 }} />
              <div className="pt-skeleton" style={{ width: '30%', height: 12 }} />
              <div className="pt-skeleton pt-skeleton-lg" />
              <div className="pt-skeleton" style={{ width: '78%' }} />
            </div>
          ) : result.kind === 'phrase' ? (
            <motion.div
              key={`phrase-${result.key}`}
              initial={{ opacity: 0, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: M3_EASE_DECELERATE }}
            >
              <div className="pt-header">
                <div className="pt-word-block">
                  <div className="pt-word-row">
                    <span className="pt-word">{result.matchedText}</span>
                    {result.display.toLowerCase() !== result.matchedText.toLowerCase() && (
                      <span className="pt-lemma">{result.display}</span>
                    )}
                  </div>
                </div>
                {onSaveCustomMeaning && (
                  <button
                    type="button"
                    className={`pt-edit-btn ${editing ? 'active' : ''}`}
                    title="自定义释义"
                    onClick={openEditor}
                  >
                    {editing ? <CloseIcon size={14} /> : <EditIcon size={14} />}
                  </button>
                )}
              </div>

              {editing && (
                <div className="pt-quick-edit">
                  <div className="pt-quick-edit-row">
                    <input
                      type="text"
                      className="pt-quick-input"
                      placeholder="输入自定义中文释义"
                      value={editMeaning}
                      onChange={(e) => setEditMeaning(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleSaveEdit();
                        if (e.key === 'Escape') setEditing(false);
                      }}
                    />
                  </div>
                  <div className="pt-quick-actions">
                    <div className="pt-quick-scope">
                      <button
                        type="button"
                        className={`pt-quick-scope-btn ${editScope === 'global' ? 'active' : ''}`}
                        onClick={() => setEditScope('global')}
                      >
                        全网
                      </button>
                      <button
                        type="button"
                        className={`pt-quick-scope-btn ${editScope === 'domains' ? 'active' : ''}`}
                        onClick={() => setEditScope('domains')}
                      >
                        仅当前站
                      </button>
                    </div>
                    <button
                      type="button"
                      className="pt-quick-save-btn"
                      disabled={saving || !editMeaning.trim()}
                      onClick={() => void handleSaveEdit()}
                    >
                      {saving ? '保存中' : '保存'}
                    </button>
                  </div>
                </div>
              )}

              <div className="pt-chips">
                <span className="pt-chip">固定短语</span>
              </div>

              <div className="pt-senses">
                {result.translations.map((tr, idx) =>
                  idx === 0 ? (
                    <motion.div
                      key={`${tr.meaning}-${idx}`}
                      className="pt-sense-best"
                      initial={{ opacity: 0, scale: 0.97 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={M3_SPRING_EXPRESSIVE}
                    >
                      <div className="pt-best-badge">
                        <SparklesIcon size={11} />
                        <span>{tr.glossaryName ? `词表 · ${tr.glossaryName}` : '短语解析'}</span>
                      </div>
                      <div className="pt-sense-line">
                        <span>{tr.meaning}</span>
                      </div>
                      {(tr.exampleEn || tr.exampleCn) && (
                        <div className="pt-example">
                          {tr.exampleEn && <div className="pt-example-en">{tr.exampleEn}</div>}
                          {tr.exampleCn && <div className="pt-example-cn">{tr.exampleCn}</div>}
                        </div>
                      )}
                    </motion.div>
                  ) : (
                    <div key={`${tr.meaning}-${idx}`} className="pt-sense-other">
                      <div className="pt-sense-line">
                        <span>{tr.meaning}</span>
                      </div>
                      {(tr.exampleEn || tr.exampleCn) && (
                        <div className="pt-example">
                          {tr.exampleEn && <div className="pt-example-en">{tr.exampleEn}</div>}
                          {tr.exampleCn && <div className="pt-example-cn">{tr.exampleCn}</div>}
                        </div>
                      )}
                    </div>
                  ),
                )}

                {result.innerWords.length > 0 && (
                  <div className="pt-inner-section">
                    <div className="pt-inner-title">短语内目标词</div>
                    {result.innerWords.map((iw) => (
                      <div key={iw.lemma} className="pt-inner-row">
                        <div className="pt-inner-head">
                          <span className="pt-inner-word">{iw.word}</span>
                          {iw.phonetic && (
                            <span className="pt-inner-phonetic">/{iw.phonetic}/</span>
                          )}
                          {iw.posLabel && <span className="pt-pos-tag">{iw.posLabel}</span>}
                        </div>
                        <div className="pt-inner-meaning">{iw.meaning}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-footer">
                <div className="pt-exam-tags">
                  {result.tags.slice(0, 4).map((tag) => (
                    <span key={tag} className="pt-exam-tag">
                      {tag}
                    </span>
                  ))}
                </div>
                <motion.button
                  type="button"
                  className="pt-known-btn"
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.95 }}
                  transition={M3_SPRING_EXPRESSIVE}
                  onClick={() => onMarkKnown(result.key, 'phrase')}
                >
                  <CheckCircleIcon size={13} />
                  <span>已认识</span>
                </motion.button>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key={`word-${result.lemma}`}
              initial={{ opacity: 0, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: M3_EASE_DECELERATE }}
            >
              <div className="pt-header">
                <div className="pt-word-block">
                  <div className="pt-word-row">
                    <span className="pt-word">{result.word}</span>
                    {result.lemma !== result.word.toLowerCase() && (
                      <span className="pt-lemma">{result.lemma}</span>
                    )}
                  </div>
                  {result.phonetic && (
                    <div className="pt-phonetic">/{result.phonetic}/</div>
                  )}
                </div>
                {onSaveCustomMeaning && (
                  <button
                    type="button"
                    className={`pt-edit-btn ${editing ? 'active' : ''}`}
                    title="自定义释义"
                    onClick={openEditor}
                  >
                    {editing ? <CloseIcon size={14} /> : <EditIcon size={14} />}
                  </button>
                )}
              </div>

              {editing && (
                <div className="pt-quick-edit">
                  <div className="pt-quick-edit-row">
                    <select
                      className="pt-quick-select"
                      value={editPos}
                      onChange={(e) => setEditPos(e.target.value)}
                    >
                      {QUICK_POS_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      className="pt-quick-input"
                      placeholder="输入自定义中文释义"
                      value={editMeaning}
                      onChange={(e) => setEditMeaning(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void handleSaveEdit();
                        if (e.key === 'Escape') setEditing(false);
                      }}
                    />
                  </div>
                  <div className="pt-quick-actions">
                    <div className="pt-quick-scope">
                      <button
                        type="button"
                        className={`pt-quick-scope-btn ${editScope === 'global' ? 'active' : ''}`}
                        onClick={() => setEditScope('global')}
                      >
                        全网
                      </button>
                      <button
                        type="button"
                        className={`pt-quick-scope-btn ${editScope === 'domains' ? 'active' : ''}`}
                        onClick={() => setEditScope('domains')}
                      >
                        仅当前站
                      </button>
                    </div>
                    <button
                      type="button"
                      className="pt-quick-save-btn"
                      disabled={saving || !editMeaning.trim()}
                      onClick={() => void handleSaveEdit()}
                    >
                      {saving ? '保存中' : '保存'}
                    </button>
                  </div>
                </div>
              )}

              <div className="pt-chips">
                <span className="pt-chip">{result.detectedPosLabel}</span>
                {result.inflectionLabel && (
                  <span className="pt-chip pt-chip-inflection">{result.inflectionLabel}</span>
                )}
                {result.domain !== 'general' && (
                  <span className="pt-chip pt-chip-tertiary">{result.domainLabel}</span>
                )}
              </div>

              <div className="pt-senses">
                {result.senses.map((sense, idx) =>
                  sense.isBest ? (
                    <motion.div
                      key={`${sense.posLabel}-${idx}`}
                      className="pt-sense-best"
                      initial={{ opacity: 0, scale: 0.97 }}
                      animate={{ opacity: 1, scale: 1 }}
                      transition={M3_SPRING_EXPRESSIVE}
                    >
                      <div className="pt-best-badge">
                        <SparklesIcon size={11} />
                        <span>
                          {sense.glossaryName ? `词表 · ${sense.glossaryName}` : '当前语境最可能'}
                        </span>
                      </div>
                      <div className="pt-sense-line">
                        {sense.posLabel && (
                          <span className="pt-pos-tag">{sense.posLabel}</span>
                        )}
                        {sense.domainTag && (
                          <span className="pt-domain-pill">{sense.domainTag}</span>
                        )}
                        <span>{sense.meaning}</span>
                      </div>
                    </motion.div>
                  ) : (
                    <div key={`${sense.posLabel}-${idx}`} className="pt-sense-other">
                      <div className="pt-sense-line">
                        {sense.posLabel && (
                          <span className="pt-pos-tag">{sense.posLabel}</span>
                        )}
                        {sense.domainTag && (
                          <span className="pt-domain-pill">{sense.domainTag}</span>
                        )}
                        <span>{sense.meaning}</span>
                      </div>
                    </div>
                  ),
                )}
              </div>

              {result.rootWord && (
                <div className="pt-root-box">
                  <div className="pt-root-head">
                    <span className="pt-root-label">派生自</span>
                    <span className="pt-root-word">{result.rootWord.word}</span>
                    {result.rootWord.phonetic && (
                      <span className="pt-root-phonetic">/{result.rootWord.phonetic}/</span>
                    )}
                    {result.rootWord.posLabel && (
                      <span className="pt-pos-tag">{result.rootWord.posLabel}</span>
                    )}
                  </div>
                  <div className="pt-root-meaning">{result.rootWord.meaning}</div>
                </div>
              )}

              <div className="pt-footer">
                <div className="pt-exam-tags">
                  {result.tags.slice(0, 4).map((tag) => (
                    <span key={tag} className="pt-exam-tag">
                      {tag}
                    </span>
                  ))}
                </div>
                <motion.button
                  type="button"
                  className="pt-known-btn"
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.95 }}
                  transition={M3_SPRING_EXPRESSIVE}
                  onClick={() => onMarkKnown(result.lemma, 'word')}
                >
                  <CheckCircleIcon size={13} />
                  <span>已认识</span>
                </motion.button>
              </div>
            </motion.div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
    </div>
  );
}
