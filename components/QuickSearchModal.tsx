import QUICK_SEARCH_CSS from './QuickSearchModal.css?inline';
import { AnimatePresence, motion } from 'motion/react';
import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  M3_EASE_DECELERATE,
  M3_SPRING_EXPRESSIVE,
  M3_SPRING_SPATIAL,
  M3_TRANSITION_EXIT,
} from '../lib/motion';
import type { QuickSearchItem } from '../lib/types';
import { CloseIcon, SearchIcon } from './Icons';

export { QUICK_SEARCH_CSS };

interface QuickSearchModalProps {
  open: boolean;
  themeVars: Record<string, string>;
  onSearch: (query: string) => Promise<QuickSearchItem[]>;
  onClose: () => void;
}

function renderHighlightedTerm(term: string, query: string) {
  const clean = query.trim();
  if (!clean || /[\u4e00-\u9fff]/.test(clean)) {
    return term;
  }
  const idx = term.toLowerCase().indexOf(clean.toLowerCase());
  if (idx === -1) return term;
  const before = term.slice(0, idx);
  const hit = term.slice(idx, idx + clean.length);
  const after = term.slice(idx + clean.length);
  return (
    <>
      {before}
      <span className="pt-qs-term-hit">{hit}</span>
      {after}
    </>
  );
}

export function QuickSearchModal({
  open,
  themeVars,
  onSearch,
  onClose,
}: QuickSearchModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const seqRef = useRef(0);
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<QuickSearchItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [settledQuery, setSettledQuery] = useState('');

  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      seqRef.current += 1;
      setItems([]);
      setActiveIndex(0);
      setExpandedId(null);
      setLoading(false);
      setSettledQuery('');
      return;
    }

    const seq = ++seqRef.current;
    setLoading(true);
    const timer = window.setTimeout(() => {
      void onSearch(trimmed)
        .then((res) => {
          if (seq !== seqRef.current) return;
          setItems(res);
          setActiveIndex(0);
          setExpandedId(null);
          setLoading(false);
          setSettledQuery(trimmed);
        })
        .catch(() => {
          if (seq !== seqRef.current) return;
          setLoading(false);
        });
    }, 35);

    return () => window.clearTimeout(timer);
  }, [query, open, onSearch]);

  useEffect(() => {
    if (!open || items.length === 0) return;
    const container = listRef.current;
    if (!container) return;
    const activeEl = container.querySelector<HTMLElement>(`[data-idx="${activeIndex}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open, items.length]);

  const jumpToWord = (word: string) => {
    setQuery(word);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (items.length > 0) {
        setActiveIndex((prev) => (prev + 1) % items.length);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length > 0) {
        setActiveIndex((prev) => (prev - 1 + items.length) % items.length);
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const target = items[activeIndex];
      if (target) {
        setExpandedId((cur) => (cur === target.id ? null : target.id));
      }
    }
  };

  const trimmedQuery = query.trim();
  const showEmpty =
    Boolean(trimmedQuery) && !loading && items.length === 0 && settledQuery === trimmedQuery;
  const showBody = Boolean(trimmedQuery) && (items.length > 0 || showEmpty);

  return (
    <div style={themeVars as CSSProperties}>
      <AnimatePresence>
        {open && (
          <motion.div
            key="pt-qs-backdrop"
            className="pt-qs-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: M3_TRANSITION_EXIT }}
            transition={{ duration: 0.16, ease: M3_EASE_DECELERATE }}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) {
                onClose();
              }
            }}
            onKeyDown={handleKeyDown}
            onKeyUp={(e) => e.stopPropagation()}
            onKeyPress={(e) => e.stopPropagation()}
          >
            <motion.div
              key="pt-qs-dialog"
              className="pt-qs-dialog"
              role="dialog"
              aria-modal="true"
              aria-label="快捷查词"
              initial={{ opacity: 0, scale: 0.94, y: -14 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -10, transition: M3_TRANSITION_EXIT }}
              transition={M3_SPRING_SPATIAL}
            >
              <div className="pt-qs-bar">
                <span className="pt-qs-search-icon">
                  <SearchIcon size={20} />
                </span>
                <input
                  ref={inputRef}
                  type="text"
                  className="pt-qs-input"
                  placeholder="搜索单词、短语或中文释义"
                  value={query}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {query && (
                  <button
                    type="button"
                    className="pt-qs-clear-btn"
                    title="清空输入"
                    onClick={() => {
                      setQuery('');
                      inputRef.current?.focus();
                    }}
                  >
                    <CloseIcon size={14} />
                  </button>
                )}
              </div>

              <AnimatePresence initial={false}>
                {showBody && (
                  <motion.div
                    key="pt-qs-body-wrap"
                    className="pt-qs-body-wrap"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={M3_SPRING_EXPRESSIVE}
                  >
              <div ref={listRef} className="pt-qs-body">
                {showEmpty ? (
                  <div className="pt-qs-empty">没有找到与「{trimmedQuery}」匹配的词条</div>
                ) : (
                  <div className="pt-qs-list">
                    {items.map((item, idx) => {
                      const isActive = idx === activeIndex;
                      const isExpanded = expandedId === item.id;
                      const previewSenses = isExpanded ? item.senses : item.senses.slice(0, 2);
                      const hasExtraDetails =
                        Boolean(item.rootWord) ||
                        item.derivedWords.length > 0 ||
                        item.examples.length > 0;

                      return (
                        <motion.div
                          key={item.id}
                          layout="position"
                          data-idx={idx}
                          data-active={isActive}
                          data-expanded={isExpanded}
                          className="pt-qs-item"
                          initial={{ opacity: 0, y: 5 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            duration: 0.16,
                            delay: Math.min(idx * 0.015, 0.12),
                            ease: M3_EASE_DECELERATE,
                          }}
                          onMouseEnter={() => setActiveIndex(idx)}
                          onClick={() => {
                            setActiveIndex(idx);
                            setExpandedId((cur) => (cur === item.id ? null : item.id));
                          }}
                        >
                          <div className="pt-qs-item-top">
                            <div className="pt-qs-term-wrap">
                              <span className="pt-qs-term">
                                {renderHighlightedTerm(item.term, query)}
                              </span>
                              {item.phonetic && (
                                <span className="pt-qs-phonetic">/{item.phonetic}/</span>
                              )}
                              {item.inflectedFrom && (
                                <span className="pt-qs-inflect-badge">
                                  ← {item.inflectedFrom}
                                </span>
                              )}
                            </div>
                            {item.tags.length > 0 && (
                              <div className="pt-qs-tags">
                                {item.tags.map((tag) => (
                                  <span
                                    key={tag}
                                    className={`pt-qs-tag ${tag === '自定义词表' ? 'pt-qs-tag-custom' : ''}`}
                                  >
                                    {tag}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="pt-qs-preview">
                            {previewSenses.map((sense, sIdx) => (
                              <div key={`${sense.posLabel}-${sIdx}`} className="pt-qs-sense-row">
                                {sense.posLabel && (
                                  <span className="pt-qs-pos">
                                    {sense.glossaryName
                                      ? `词表 · ${sense.glossaryName}`
                                      : sense.posLabel}
                                  </span>
                                )}
                                {sense.domainTag && (
                                  <span className="pt-qs-domain">{sense.domainTag}</span>
                                )}
                                <span className="pt-qs-sense-meaning">{sense.meaning}</span>
                              </div>
                            ))}
                          </div>

                          <AnimatePresence initial={false}>
                            {isExpanded && hasExtraDetails && (
                              <motion.div
                                key="expanded"
                                className="pt-qs-expanded"
                                initial={{ opacity: 0, height: 0 }}
                                animate={{ opacity: 1, height: 'auto' }}
                                exit={{ opacity: 0, height: 0 }}
                                transition={M3_SPRING_EXPRESSIVE}
                                onClick={(e) => e.stopPropagation()}
                              >
                                {item.rootWord && (
                                  <div className="pt-qs-section">
                                    <span className="pt-qs-section-label">派生词根</span>
                                    <button
                                      type="button"
                                      className="pt-qs-root-card"
                                      onClick={() => jumpToWord(item.rootWord!.word)}
                                    >
                                      <div className="pt-qs-root-head">
                                        <span className="pt-qs-root-word">
                                          {item.rootWord.word}
                                        </span>
                                        {item.rootWord.phonetic && (
                                          <span className="pt-qs-phonetic">
                                            /{item.rootWord.phonetic}/
                                          </span>
                                        )}
                                        {item.rootWord.posLabel && (
                                          <span className="pt-qs-pos">
                                            {item.rootWord.posLabel}
                                          </span>
                                        )}
                                      </div>
                                      <div className="pt-qs-root-meaning">
                                        {item.rootWord.meaning}
                                      </div>
                                    </button>
                                  </div>
                                )}

                                {item.derivedWords.length > 0 && (
                                  <div className="pt-qs-section">
                                    <span className="pt-qs-section-label">派生词</span>
                                    <div className="pt-qs-derived-grid">
                                      {item.derivedWords.map((dw) => (
                                        <button
                                          key={dw.word}
                                          type="button"
                                          className="pt-qs-derived-chip"
                                          onClick={() => jumpToWord(dw.word)}
                                        >
                                          <span className="pt-qs-derived-word">{dw.word}</span>
                                          {dw.posLabel && (
                                            <span className="pt-qs-pos">{dw.posLabel}</span>
                                          )}
                                          <span className="pt-qs-derived-gloss">{dw.meaning}</span>
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                )}

                                {item.examples.length > 0 && (
                                  <div className="pt-qs-section">
                                    <span className="pt-qs-section-label">双语例句</span>
                                    {item.examples.map((ex, eIdx) => (
                                      <div key={eIdx} className="pt-qs-example-card">
                                        {ex.en && <div className="pt-qs-example-en">{ex.en}</div>}
                                        {ex.cn && <div className="pt-qs-example-cn">{ex.cn}</div>}
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </motion.div>
                      );
                    })}
                  </div>
                )}
              </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
