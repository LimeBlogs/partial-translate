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
  M3_EASE_EMPHASIZED,
  M3_SPRING_EXPRESSIVE,
  M3_SPRING_SPATIAL,
  M3_TRANSITION_EXIT,
} from '../lib/motion';
import type { QuickSearchItem, SentencePosResult, SentencePosToken } from '../lib/types';
import type { AnchorRect } from './HoverCard';
import { CloseIcon, SearchIcon } from './Icons';

export { QUICK_SEARCH_CSS };

interface QuickSearchModalProps {
  open: boolean;
  themeVars: Record<string, string>;
  onSearch: (query: string) => Promise<QuickSearchItem[]>;
  onAnalyzeSentencePos: (sentence: string) => Promise<SentencePosResult>;
  onHoverSentenceWord: (token: SentencePosToken, sentence: string, rect: AnchorRect) => void;
  onLeaveSentenceWord: () => void;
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
  onAnalyzeSentencePos,
  onHoverSentenceWord,
  onLeaveSentenceWord,
  onClose,
}: QuickSearchModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const seqRef = useRef(0);
  const scrollRafRef = useRef<number | null>(null);
  const pendingAutoExpandRef = useRef<string | null>(null);
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<QuickSearchItem[]>([]);
  const [posResult, setPosResult] = useState<SentencePosResult | null>(null);
  const [renderedMode, setRenderedMode] = useState<'search' | 'pos'>('search');
  const [renderedItems, setRenderedItems] = useState<QuickSearchItem[]>([]);
  const [renderedQuery, setRenderedQuery] = useState('');
  const [renderedPosResult, setRenderedPosResult] = useState<SentencePosResult | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const trimmedStart = query.trimStart();
  const isPosMode = /^[!！]/.test(trimmedStart);
  const posSentence = isPosMode ? trimmedStart.slice(1).trim() : '';

  const cancelSmoothScroll = () => {
    if (scrollRafRef.current !== null) {
      window.cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }
  };

  const smoothScrollTo = (targetTop: number, duration = 220) => {
    const container = listRef.current;
    if (!container) return;
    cancelSmoothScroll();
    const maxTop = Math.max(0, container.scrollHeight - container.clientHeight);
    const clamped = Math.max(0, Math.min(maxTop, targetTop));
    const startTop = container.scrollTop;
    const diff = clamped - startTop;
    if (Math.abs(diff) < 1) {
      container.scrollTop = clamped;
      return;
    }
    const startTime = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      container.scrollTop = startTop + diff * eased;
      if (t < 1) {
        scrollRafRef.current = window.requestAnimationFrame(step);
      } else {
        scrollRafRef.current = null;
      }
    };
    scrollRafRef.current = window.requestAnimationFrame(step);
  };

  const scrollItemIntoView = (idx: number, duration = 200, preferFull = false) => {
    const container = listRef.current;
    if (!container) return;
    const el = container.querySelector<HTMLElement>(`[data-idx="${idx}"]`);
    if (!el) return;
    const pad = 14;
    const cRect = container.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const relTop = eRect.top - cRect.top + container.scrollTop;
    const relBottom = relTop + el.offsetHeight;
    const viewTop = container.scrollTop;
    const viewBottom = viewTop + container.clientHeight;

    if (preferFull && el.offsetHeight + pad * 2 > container.clientHeight) {
      smoothScrollTo(relTop - pad, duration);
      return;
    }
    if (relTop < viewTop + pad) {
      smoothScrollTo(relTop - pad, duration);
    } else if (relBottom > viewBottom - pad) {
      smoothScrollTo(relBottom - container.clientHeight + pad, duration);
    }
  };

  useEffect(() => {
    if (!open) {
      cancelSmoothScroll();
      return;
    }
    const raf = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => {
      window.cancelAnimationFrame(raf);
      cancelSmoothScroll();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;

    if (isPosMode) {
      pendingAutoExpandRef.current = null;
      setItems([]);
      setActiveIndex(0);
      setExpandedId(null);
      if (!posSentence) {
        seqRef.current += 1;
        setPosResult(null);
        setLoading(false);
        onLeaveSentenceWord();
        return;
      }

      const seq = ++seqRef.current;
      setLoading(true);
      const timer = window.setTimeout(() => {
        void onAnalyzeSentencePos(posSentence)
          .then((res) => {
            if (seq !== seqRef.current) return;
            setPosResult(res);
            setLoading(false);
          })
          .catch(() => {
            if (seq !== seqRef.current) return;
            setLoading(false);
          });
      }, 180);

      return () => window.clearTimeout(timer);
    }

    setPosResult(null);
    onLeaveSentenceWord();

    const trimmed = query.trim();
    if (!trimmed) {
      seqRef.current += 1;
      pendingAutoExpandRef.current = null;
      setItems([]);
      setActiveIndex(0);
      setExpandedId(null);
      setLoading(false);
      return;
    }

    const seq = ++seqRef.current;
    setLoading(true);
    const timer = window.setTimeout(() => {
      void onSearch(trimmed)
        .then((res) => {
          if (seq !== seqRef.current) return;
          const autoTarget = pendingAutoExpandRef.current;
          pendingAutoExpandRef.current = null;
          setItems(res);
          if (autoTarget) {
            const matchIdx = res.findIndex((item) => item.term.toLowerCase() === autoTarget);
            const targetIdx = matchIdx !== -1 ? matchIdx : 0;
            setActiveIndex(targetIdx);
            setExpandedId(res[targetIdx]?.id ?? null);
          } else {
            setActiveIndex(0);
            setExpandedId(null);
          }
          setLoading(false);
        })
        .catch(() => {
          if (seq !== seqRef.current) return;
          setLoading(false);
        });
    }, 35);

    return () => window.clearTimeout(timer);
  }, [query, isPosMode, posSentence, open, onSearch, onAnalyzeSentencePos, onLeaveSentenceWord]);

  useEffect(() => {
    if (!open || !expandedId) return;
    const idx = items.findIndex((item) => item.id === expandedId);
    if (idx === -1) return;
    const raf1 = window.requestAnimationFrame(() => {
      scrollItemIntoView(idx, 240, true);
    });
    const timer = window.setTimeout(() => {
      scrollItemIntoView(idx, 260, true);
    }, 240);
    return () => {
      window.cancelAnimationFrame(raf1);
      window.clearTimeout(timer);
    };
  }, [expandedId, open, items]);

  const jumpToWord = (word: string) => {
    const clean = word.trim();
    const targetLower = clean.toLowerCase();
    if (query.trim().toLowerCase() === targetLower) {
      const matchIdx = items.findIndex((item) => item.term.toLowerCase() === targetLower);
      const matched = matchIdx !== -1 ? items[matchIdx] : undefined;
      if (matched) {
        setActiveIndex(matchIdx);
        setExpandedId(matched.id);
      }
      inputRef.current?.focus();
      return;
    }
    pendingAutoExpandRef.current = targetLower;
    setQuery(clean);
    smoothScrollTo(0, 220);
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (isPosMode) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (items.length > 0) {
        const wrapped = activeIndex === items.length - 1;
        const nextIdx = wrapped ? 0 : activeIndex + 1;
        setActiveIndex(nextIdx);
        if (wrapped) {
          smoothScrollTo(0, 340);
        } else {
          scrollItemIntoView(nextIdx, 180, false);
        }
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (items.length > 0) {
        const wrapped = activeIndex === 0;
        const nextIdx = wrapped ? items.length - 1 : activeIndex - 1;
        setActiveIndex(nextIdx);
        if (wrapped) {
          const container = listRef.current;
          if (container) {
            smoothScrollTo(container.scrollHeight, 340);
          }
        } else {
          scrollItemIntoView(nextIdx, 180, false);
        }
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

  const hasQuery = query.trim().length > 0;
  const hasSettledContent = panelOpen && (isPosMode ? posSentence.length > 0 : hasQuery);
  const shouldShowPanel = isPosMode
    ? posSentence.length > 0 &&
      (Boolean(posResult && posResult.tokens.length > 0) || hasSettledContent)
    : hasQuery && (items.length > 0 || !loading || hasSettledContent);

  useEffect(() => {
    if (!shouldShowPanel) return;
    if (isPosMode) {
      if (posResult && posResult.tokens.length > 0) {
        setRenderedMode('pos');
        setRenderedPosResult(posResult);
      }
    } else if (items.length > 0 || !loading) {
      setRenderedMode('search');
      setRenderedItems(items);
      setRenderedQuery(query.trim());
    }
  }, [shouldShowPanel, isPosMode, posResult, items, query, loading]);

  useEffect(() => {
    if (!shouldShowPanel) {
      setPanelOpen(false);
      const timer = window.setTimeout(() => {
        setRenderedItems([]);
        setRenderedQuery('');
        setRenderedPosResult(null);
      }, 260);
      return () => window.clearTimeout(timer);
    }

    if (panelOpen) return;

    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        setPanelOpen(true);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
    };
  }, [shouldShowPanel, panelOpen]);

  const showBodyContent =
    panelOpen ||
    renderedItems.length > 0 ||
    renderedQuery.length > 0 ||
    Boolean(renderedPosResult && renderedPosResult.tokens.length > 0);

  return (
    <div style={themeVars as CSSProperties}>
      <AnimatePresence>
        {open && (
          <motion.div
            key="pt-qs-layer"
            className="pt-qs-layer"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: M3_TRANSITION_EXIT }}
            transition={{ duration: 0.18, ease: M3_EASE_EMPHASIZED }}
            onKeyDown={handleKeyDown}
            onKeyUp={(e) => e.stopPropagation()}
            onKeyPress={(e) => e.stopPropagation()}
          >
            <div className="pt-qs-scrim" />
            <div
              className="pt-qs-stage"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) {
                  onClose();
                }
              }}
            >
              <motion.div
                key="pt-qs-dialog"
                className="pt-qs-dialog"
                role="dialog"
                aria-modal="true"
                aria-label="快捷查词"
                initial={{ opacity: 0, scale: 0.95, y: -12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: -8, transition: M3_TRANSITION_EXIT }}
                transition={M3_SPRING_SPATIAL}
              >
                <div className="pt-qs-bar" data-open={panelOpen}>
                  <span className="pt-qs-search-icon">
                    <SearchIcon size={21} />
                  </span>
                  {isPosMode && <span className="pt-qs-mode-badge">词性</span>}
                  <input
                    ref={inputRef}
                    type="text"
                    className="pt-qs-input"
                    placeholder="搜索单词、短语或中文，输入 ! 开头分析句子词性..."
                    value={query}
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(e) => {
                      pendingAutoExpandRef.current = null;
                      setQuery(e.target.value);
                    }}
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
                      <CloseIcon size={15} />
                    </button>
                  )}
                </div>

                <div className="pt-qs-body-grid" data-open={panelOpen}>
                  <div className="pt-qs-body-clip">
                    {showBodyContent && (
                      <div
                        ref={listRef}
                        className="pt-qs-body"
                        onWheel={() => {
                          cancelSmoothScroll();
                          if (renderedMode === 'pos') {
                            onLeaveSentenceWord();
                          }
                        }}
                      >
                        {renderedMode === 'pos' && renderedPosResult ? (
                          <div className="pt-qs-pos-view">
                            <div className="pt-qs-pos-sentence">
                              {renderedPosResult.tokens.map((token) => {
                                if (token.kind === 'text') {
                                  return (
                                    <span key={token.id} className="pt-qs-pos-text">
                                      {token.text}
                                    </span>
                                  );
                                }
                                return (
                                  <span
                                    key={token.id}
                                    className="pt-qs-pos-word"
                                    data-common={Boolean(token.isCommon)}
                                    data-hoverable={Boolean(token.hasDict)}
                                    onMouseEnter={(e) => {
                                      if (!token.hasDict) return;
                                      const rect = e.currentTarget.getBoundingClientRect();
                                      onHoverSentenceWord(token, renderedPosResult.sentence, {
                                        left: rect.left,
                                        top: rect.top,
                                        bottom: rect.bottom,
                                        width: rect.width,
                                        height: rect.height,
                                      });
                                    }}
                                    onMouseLeave={() => {
                                      if (!token.hasDict) return;
                                      onLeaveSentenceWord();
                                    }}
                                  >
                                    <span className="pt-qs-pos-word-text">{token.text}</span>
                                    {token.posShort && (
                                      <span
                                        className="pt-qs-pos-tag"
                                        data-pos={token.pos ?? 'other'}
                                      >
                                        {token.posShort}
                                      </span>
                                    )}
                                  </span>
                                );
                              })}
                            </div>
                          </div>
                        ) : renderedItems.length === 0 ? (
                          <div className="pt-qs-empty">
                            未找到与「{renderedQuery}」匹配的词条
                          </div>
                        ) : (
                          <div className="pt-qs-list">
                            {renderedItems.map((item, idx) => {
                              const isActive = idx === activeIndex;
                              const isExpanded = expandedId === item.id;
                              const previewSenses = isExpanded
                                ? item.senses
                                : item.senses.slice(0, 2);
                              const hasExtraDetails =
                                Boolean(item.rootWord) ||
                                item.derivedWords.length > 0 ||
                                item.examples.length > 0;

                              return (
                                <div
                                  key={item.id}
                                  data-idx={idx}
                                  data-active={isActive}
                                  data-expanded={isExpanded}
                                  className="pt-qs-item"
                                  onMouseEnter={() => setActiveIndex(idx)}
                                  onClick={() => {
                                    setActiveIndex(idx);
                                    setExpandedId((cur) => (cur === item.id ? null : item.id));
                                  }}
                                >
                                  <div className="pt-qs-item-top">
                                    <div className="pt-qs-term-wrap">
                                      <span className="pt-qs-term">
                                        {renderHighlightedTerm(item.term, renderedQuery)}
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
                                      <div
                                        key={`${sense.posLabel}-${sIdx}`}
                                        className="pt-qs-sense-row"
                                      >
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
                                        className="pt-qs-expanded-wrap"
                                        initial={{ opacity: 0, height: 0 }}
                                        animate={{ opacity: 1, height: 'auto' }}
                                        exit={{ opacity: 0, height: 0 }}
                                        transition={M3_SPRING_EXPRESSIVE}
                                        onAnimationComplete={() => {
                                          if (expandedId === item.id) {
                                            scrollItemIntoView(idx, 200, true);
                                          }
                                        }}
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <div className="pt-qs-expanded">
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
                                                    <span className="pt-qs-derived-word">
                                                      {dw.word}
                                                    </span>
                                                    {dw.posLabel && (
                                                      <span className="pt-qs-pos">
                                                        {dw.posLabel}
                                                      </span>
                                                    )}
                                                    <span className="pt-qs-derived-gloss">
                                                      {dw.meaning}
                                                    </span>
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
                                                  {ex.en && (
                                                    <div className="pt-qs-example-en">{ex.en}</div>
                                                  )}
                                                  {ex.cn && (
                                                    <div className="pt-qs-example-cn">{ex.cn}</div>
                                                  )}
                                                </div>
                                              ))}
                                            </div>
                                          )}
                                        </div>
                                      </motion.div>
                                    )}
                                  </AnimatePresence>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </motion.div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
