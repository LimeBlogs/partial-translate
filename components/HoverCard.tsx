import HOVER_CARD_CSS from './HoverCard.css?inline';
import { AnimatePresence, motion } from 'motion/react';
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  M3_EASE_DECELERATE,
  M3_SPRING_EXPRESSIVE,
  M3_SPRING_SPATIAL,
  M3_TRANSITION_EXIT,
} from '../lib/motion';
import type { CardAnimationStyle, GlossaryScope, LookupResult } from '../lib/types';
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
  cardKey?: string | number;
  anchor: AnchorRect | null;
  hostOffset?: { x: number; y: number };
  result: LookupResult | null;
  themeVars: Record<string, string>;
  animationStyle?: CardAnimationStyle;
  strictHoverOnly?: boolean;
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

export { HOVER_CARD_CSS };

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

function computeCardCoords(
  anchor: AnchorRect,
  cardHeight: number,
): { left: number; top: number; above: boolean } {
  const cardWidth = 264;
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

  return { left, top, above };
}

export function HoverCard({
  visible,
  loading,
  cardKey = 0,
  anchor,
  hostOffset = { x: 0, y: 0 },
  result,
  themeVars,
  animationStyle = 'fade',
  strictHoverOnly = false,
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
  const [measuredHeight, setMeasuredHeight] = useState(186);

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
    setSaving(true);
    try {
      const term = result.kind === 'word' ? result.word : result.matchedText;
      await onSaveCustomMeaning({
        term,
        pos: result.kind === 'word' && clean ? editPos || undefined : undefined,
        meaning: clean,
        scope: editScope,
      });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  useLayoutEffect(() => {
    if (!visible || !anchor) return;
    const h = cardRef.current?.offsetHeight;
    if (h && h > 0 && h !== measuredHeight) {
      setMeasuredHeight(h);
    }
  }, [visible, anchor, result, loading, editing, measuredHeight]);

  const coords = anchor ? computeCardCoords(anchor, measuredHeight) : null;

  const motionSpec = (() => {
    const above = coords?.above ?? false;
    if (animationStyle === 'none') {
      return {
        initial: false as const,
        animate: { opacity: 1 },
        exit: { opacity: 0, transition: { duration: 0 } },
        transition: { duration: 0 },
        origin: 'center',
      };
    }
    if (animationStyle === 'spring') {
      return {
        initial: { opacity: 0, scale: 0.92, y: above ? 8 : -8 },
        animate: { opacity: 1, scale: 1, y: 0 },
        exit: { opacity: 0, scale: 0.95, y: above ? 5 : -5, transition: M3_TRANSITION_EXIT },
        transition: M3_SPRING_SPATIAL,
        origin: above ? 'bottom center' : 'top center',
      };
    }
    if (animationStyle === 'reveal') {
      return {
        initial: { opacity: 0, scaleY: 0.84, scaleX: 0.96 },
        animate: { opacity: 1, scaleY: 1, scaleX: 1 },
        exit: { opacity: 0, scaleY: 0.9, scaleX: 0.98, transition: M3_TRANSITION_EXIT },
        transition: { duration: 0.18, ease: M3_EASE_DECELERATE },
        origin: above ? 'bottom center' : 'top center',
      };
    }
    return {
      initial: { opacity: 0, y: above ? 5 : -5 },
      animate: { opacity: 1, y: 0 },
      exit: { opacity: 0, y: above ? 4 : -4, transition: M3_TRANSITION_EXIT },
      transition: { duration: 0.16, ease: M3_EASE_DECELERATE },
      origin: 'center',
    };
  })();

  return (
    <div style={themeVars as CSSProperties}>
      <AnimatePresence>
        {visible && anchor && coords && (
          <motion.div
            key={cardKey}
            ref={cardRef}
            className="pt-card"
            style={{
              left: coords.left - hostOffset.x,
              top: coords.top - hostOffset.y,
              transformOrigin: motionSpec.origin,
              pointerEvents: strictHoverOnly ? 'none' : undefined,
            }}
            onMouseEnter={() => {
              if (!strictHoverOnly) onMouseEnter();
            }}
            onMouseLeave={() => {
              if (!editing && !strictHoverOnly) onMouseLeave();
            }}
            onKeyDown={(e) => {
              if (editing) e.stopPropagation();
            }}
            onKeyUp={(e) => {
              if (editing) e.stopPropagation();
            }}
            onKeyPress={(e) => {
              if (editing) e.stopPropagation();
            }}
            initial={motionSpec.initial}
            animate={motionSpec.animate}
            exit={motionSpec.exit}
            transition={motionSpec.transition}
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
                      placeholder="中文释义，留空设为专有名词"
                      value={editMeaning}
                      onChange={(e) => setEditMeaning(e.target.value)}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleSaveEdit();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setEditing(false);
                        }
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
                      disabled={saving}
                      onClick={() => void handleSaveEdit()}
                    >
                      {saving ? '保存中' : editMeaning.trim() ? '保存' : '设为专有名词'}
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
                      placeholder="中文释义，留空设为专有名词"
                      value={editMeaning}
                      onChange={(e) => setEditMeaning(e.target.value)}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleSaveEdit();
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          setEditing(false);
                        }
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
                      disabled={saving}
                      onClick={() => void handleSaveEdit()}
                    >
                      {saving ? '保存中' : editMeaning.trim() ? '保存' : '设为专有名词'}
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
