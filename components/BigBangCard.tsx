import BIG_BANG_CSS from './BigBangCard.css?inline';
import { AnimatePresence, motion } from 'motion/react';
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  M3_EASE_DECELERATE,
  M3_SPRING_EXPRESSIVE,
  M3_SPRING_SPATIAL,
  M3_TRANSITION_EXIT,
} from '../lib/motion';
import type { BingWebResult, ExplodeChip, LookupResult } from '../lib/types';
import type { AnchorRect } from './HoverCard';
import {
  CheckCircleIcon,
  CloseIcon,
  CopyIcon,
  RefreshIcon,
  SettingsIcon,
  SparklesIcon,
  TranslateIcon,
} from './Icons';
import { M3LoadingIndicator } from './M3LoadingIndicator';

export type BingLoadStatus = 'idle' | 'loading' | 'done' | 'error';
export type BigBangTab = 'words' | 'translate';
export type BigBangTranslateStatus =
  | 'idle'
  | 'streaming'
  | 'done'
  | 'error'
  | 'not-configured';

export interface BigBangTranslationState {
  status: BigBangTranslateStatus;
  sourceText: string;
  translatedText: string;
  fromCache: boolean;
  error: string | null;
  contextCount: number;
  canExpandSentence: boolean;
  usingFullSentence: boolean;
}

export interface BigBangState {
  mode: 'idle' | 'trigger' | 'exploded';
  activeTab: BigBangTab;
  anchor: AnchorRect | null;
  chips: ExplodeChip[];
  activeChipId: string | null;
  subWord: string | null;
  detailLoading: boolean;
  detail: LookupResult | null;
  bingStatus: BingLoadStatus;
  bingData: BingWebResult | null;
  translation: BigBangTranslationState;
}

interface BigBangCardProps {
  state: BigBangState;
  hostOffset?: { x: number; y: number };
  bingWebEnabled: boolean;
  themeVars: Record<string, string>;
  onTriggerClick: () => void;
  onSwitchTab: (tab: BigBangTab) => void;
  onSelectChip: (chip: ExplodeChip) => void;
  onInspectSubWord: (word: string) => void;
  onBackToPhrase: () => void;
  onRequestBingWeb: (word: string) => void;
  onMarkKnown: (id: string, kind: 'word' | 'phrase') => void;
  onToggleFullSentence: () => void;
  onRetranslate: () => void;
  onOpenLlmSettings: () => void;
  onClose: () => void;
}

export { BIG_BANG_CSS };

function computeFabCoords(anchor: AnchorRect): { left: number; top: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 12;
  const fabSize = 32;
  const left = Math.max(
    margin,
    Math.min(vw - fabSize - margin, anchor.left + anchor.width + 4),
  );
  const top =
    vh - anchor.bottom > fabSize + 10
      ? anchor.bottom + 4
      : Math.max(margin, anchor.top - fabSize - 4);
  return { left, top };
}

function computeBigBangCoords(
  anchor: AnchorRect,
  cardH: number,
): { left: number; top: number; above: boolean } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 12;
  const cardW = 368;
  const left = Math.max(
    margin,
    Math.min(vw - cardW - margin, anchor.left + anchor.width / 2 - cardW / 2),
  );
  const spaceBelow = vh - anchor.bottom - margin;
  const above = spaceBelow < cardH && anchor.top > cardH + margin;
  const top = above
    ? Math.max(margin, anchor.top - cardH - 10)
    : Math.min(vh - cardH - margin, anchor.bottom + 10);
  return { left, top, above };
}

export function BigBangCard({
  state,
  hostOffset = { x: 0, y: 0 },
  bingWebEnabled,
  themeVars,
  onTriggerClick,
  onSwitchTab,
  onSelectChip,
  onInspectSubWord,
  onBackToPhrase,
  onRequestBingWeb,
  onMarkKnown,
  onToggleFullSentence,
  onRetranslate,
  onOpenLlmSettings,
  onClose,
}: BigBangCardProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const detailScrollRef = useRef<HTMLDivElement | null>(null);
  const transScrollRef = useRef<HTMLDivElement | null>(null);
  const webSentinelRef = useRef<HTMLDivElement | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const dragOriginRef = useRef<{
    startX: number;
    startY: number;
    origLeft: number;
    origTop: number;
  } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [dragPos, setDragPos] = useState<{ left: number; top: number } | null>(null);
  const [lockedPos, setLockedPos] = useState<{ left: number; top: number; above: boolean } | null>(
    null,
  );
  const [copied, setCopied] = useState(false);

  function clearHoverTimer() {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  }

  useEffect(() => {
    setDragPos(null);
    setLockedPos(null);
    setDragging(false);
    setCopied(false);
    dragOriginRef.current = null;
    if (state.mode !== 'trigger') {
      clearHoverTimer();
    }
    return () => {
      clearHoverTimer();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, [state.anchor, state.mode]);

  useEffect(() => {
    if (!dragging) return;

    function handlePointerMove(e: PointerEvent) {
      const origin = dragOriginRef.current;
      if (!origin) return;
      const cardW = cardRef.current?.offsetWidth ?? 368;
      const cardH = cardRef.current?.offsetHeight ?? 280;
      const margin = 8;
      const nextLeft = Math.max(
        margin,
        Math.min(window.innerWidth - cardW - margin, origin.origLeft + (e.clientX - origin.startX)),
      );
      const nextTop = Math.max(
        margin,
        Math.min(window.innerHeight - cardH - margin, origin.origTop + (e.clientY - origin.startY)),
      );
      setDragPos({ left: nextLeft, top: nextTop });
    }

    function handlePointerUp() {
      setDragging(false);
      dragOriginRef.current = null;
    }

    window.addEventListener('pointermove', handlePointerMove, true);
    window.addEventListener('pointerup', handlePointerUp, true);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove, true);
      window.removeEventListener('pointerup', handlePointerUp, true);
    };
  }, [dragging]);

  useLayoutEffect(() => {
    if (state.mode !== 'exploded' || !state.anchor || dragPos) return;
    const h = cardRef.current?.offsetHeight;
    if (!h || h <= 0) return;
    const margin = 12;
    const vh = window.innerHeight;
    if (!lockedPos) {
      setLockedPos(computeBigBangCoords(state.anchor, h));
      return;
    }
    if (lockedPos.top + h > vh - margin) {
      const clampedTop = Math.max(margin, vh - h - margin);
      if (clampedTop !== lockedPos.top) {
        setLockedPos({ ...lockedPos, top: clampedTop });
      }
    }
  }, [
    state.anchor,
    state.mode,
    state.activeTab,
    state.chips.length,
    state.detail,
    state.detailLoading,
    state.translation.status,
    state.translation.translatedText.length,
    dragPos,
    lockedPos,
  ]);

  useEffect(() => {
    if (state.activeTab !== 'translate' || state.translation.status !== 'streaming') return;
    const el = transScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [state.activeTab, state.translation.status, state.translation.translatedText]);

  function handleCopyTranslation() {
    const text = state.translation.translatedText.trim();
    if (!text) return;
    void navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null;
      setCopied(false);
    }, 1500);
  }

  const fabPos = state.anchor ? computeFabCoords(state.anchor) : { left: 16, top: 16 };
  const cardPos =
    lockedPos ??
    (state.anchor ? computeBigBangCoords(state.anchor, 320) : { left: 16, top: 16, above: false });
  const activeChip = state.chips.find((c) => c.id === state.activeChipId) ?? null;
  const activeQueryWord = state.subWord ?? activeChip?.text ?? '';
  const resolvedLeft = dragPos ? dragPos.left : cardPos.left;
  const resolvedTop = dragPos ? dragPos.top : cardPos.top;

  useEffect(() => {
    if (
      state.mode !== 'exploded' ||
      state.activeTab !== 'words' ||
      !bingWebEnabled ||
      !activeQueryWord ||
      state.detailLoading ||
      state.bingStatus !== 'idle'
    ) {
      return;
    }

    const sentinel = webSentinelRef.current;
    const scrollRoot = detailScrollRef.current;
    if (!sentinel || !scrollRoot) return;

    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          onRequestBingWeb(activeQueryWord);
          io.disconnect();
        }
      },
      { root: scrollRoot, threshold: 0.05 },
    );
    io.observe(sentinel);
    return () => io.disconnect();
  }, [
    state.mode,
    state.activeTab,
    bingWebEnabled,
    activeQueryWord,
    state.detailLoading,
    state.bingStatus,
    onRequestBingWeb,
  ]);

  return (
    <div style={themeVars as CSSProperties}>
      <AnimatePresence>
        {state.mode === 'trigger' && state.anchor && (
          <motion.button
            key="bb-fab"
            type="button"
            aria-label="展开大爆炸拆词"
            className="pt-bb-fab"
            style={{ left: fabPos.left - hostOffset.x, top: fabPos.top - hostOffset.y }}
            initial={{ opacity: 0, scale: 0.65, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.78, transition: M3_TRANSITION_EXIT }}
            whileHover={{ scale: 1.08 }}
            whileTap={{ scale: 0.92 }}
            transition={M3_SPRING_EXPRESSIVE}
            onMouseEnter={() => {
              clearHoverTimer();
              hoverTimerRef.current = window.setTimeout(() => {
                hoverTimerRef.current = null;
                onTriggerClick();
              }, 380);
            }}
            onMouseLeave={() => {
              clearHoverTimer();
            }}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.stopPropagation();
              clearHoverTimer();
              onTriggerClick();
            }}
          >
            <TranslateIcon size={17} />
          </motion.button>
        )}

        {state.mode === 'exploded' && state.anchor && (
          <motion.div
            key="bb-card"
            ref={cardRef}
            className="pt-bb-card"
            style={{
              left: resolvedLeft - hostOffset.x,
              top: resolvedTop - hostOffset.y,
            }}
            initial={{
              opacity: 0,
              scale: 0.9,
              y: cardPos.above ? 8 : -8,
            }}
            animate={{
              opacity: 1,
              scale: 1,
              y: 0,
            }}
            exit={{
              opacity: 0,
              scale: 0.94,
              y: cardPos.above ? 6 : -6,
              transition: M3_TRANSITION_EXIT,
            }}
            transition={dragging ? { duration: 0 } : M3_SPRING_SPATIAL}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div
              className="pt-bb-top"
              data-dragging={dragging}
              onPointerDown={(e) => {
                if ((e.target as HTMLElement | null)?.closest?.('button')) return;
                e.preventDefault();
                dragOriginRef.current = {
                  startX: e.clientX,
                  startY: e.clientY,
                  origLeft: resolvedLeft,
                  origTop: resolvedTop,
                };
                setDragging(true);
              }}
            >
              <div className="pt-bb-tabs" role="tablist" aria-label="大爆炸功能切换">
                <button
                  type="button"
                  role="tab"
                  aria-selected={state.activeTab === 'words'}
                  className="pt-bb-tab"
                  data-active={state.activeTab === 'words'}
                  onClick={() => onSwitchTab('words')}
                >
                  <SparklesIcon size={13} />
                  <span>单词</span>
                  {state.chips.length > 0 && (
                    <span className="pt-bb-tab-badge">{state.chips.length}</span>
                  )}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={state.activeTab === 'translate'}
                  className="pt-bb-tab"
                  data-active={state.activeTab === 'translate'}
                  onClick={() => onSwitchTab('translate')}
                >
                  <TranslateIcon size={13} />
                  <span>翻译</span>
                </button>
              </div>
              <button
                type="button"
                className="pt-bb-close"
                aria-label="关闭"
                onClick={onClose}
              >
                <CloseIcon size={14} />
              </button>
            </div>

            {state.activeTab === 'translate' ? (
              <motion.div
                key="bb-translate-pane"
                className="pt-bb-trans-pane"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16, ease: M3_EASE_DECELERATE }}
              >
                <div className="pt-bb-src-box">
                  <div className="pt-bb-src-text">{state.translation.sourceText}</div>
                  {state.translation.canExpandSentence && (
                    <div className="pt-bb-src-actions">
                      <button
                        type="button"
                        className="pt-bb-scope-btn"
                        onClick={onToggleFullSentence}
                      >
                        {state.translation.usingFullSentence ? '只翻所选' : '翻整句'}
                      </button>
                    </div>
                  )}
                </div>

                <div ref={transScrollRef} className="pt-bb-trans-body">
                  {state.translation.status === 'not-configured' ? (
                    <div className="pt-bb-trans-empty">
                      <div className="pt-bb-trans-empty-title">尚未配置大模型</div>
                      <div className="pt-bb-trans-empty-desc">
                        先在设置页填写接口地址与模型名称，即可开启划词翻译
                      </div>
                      <button
                        type="button"
                        className="pt-bb-primary-btn"
                        onClick={onOpenLlmSettings}
                      >
                        <SettingsIcon size={14} />
                        <span>前往大模型设置</span>
                      </button>
                    </div>
                  ) : state.translation.status === 'streaming' &&
                    !state.translation.translatedText ? (
                    <M3LoadingIndicator size={36} label="正在翻译…" />
                  ) : (
                    <>
                      {state.translation.translatedText && (
                        <div className="pt-bb-trans-text">
                          {state.translation.translatedText}
                          {state.translation.status === 'streaming' && (
                            <span className="pt-bb-cursor" />
                          )}
                        </div>
                      )}
                      {state.translation.status === 'error' && (
                        <div className="pt-bb-trans-error">
                          <span>{state.translation.error || '翻译失败，请稍后重试'}</span>
                          <button
                            type="button"
                            className="pt-bb-retry-btn"
                            onClick={onRetranslate}
                          >
                            重试
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {(state.translation.status === 'done' ||
                  state.translation.status === 'streaming') && (
                  <div className="pt-bb-trans-foot">
                    <span className="pt-bb-trans-meta">
                      {state.translation.status === 'streaming'
                        ? '正在生成…'
                        : state.translation.fromCache
                          ? '来自缓存'
                          : state.translation.contextCount > 0
                            ? `已参考上下文 ${state.translation.contextCount} 句`
                            : '大模型译文'}
                    </span>
                    <div className="pt-bb-trans-actions">
                      <button
                        type="button"
                        className="pt-bb-action-btn"
                        disabled={!state.translation.translatedText.trim()}
                        onClick={handleCopyTranslation}
                      >
                        {copied ? <CheckCircleIcon size={13} /> : <CopyIcon size={13} />}
                        <span>{copied ? '已复制' : '复制'}</span>
                      </button>
                      <button
                        type="button"
                        className="pt-bb-action-btn"
                        disabled={state.translation.status === 'streaming'}
                        onClick={onRetranslate}
                      >
                        <RefreshIcon size={13} />
                        <span>重新翻译</span>
                      </button>
                    </div>
                  </div>
                )}
              </motion.div>
            ) : state.chips.length === 0 ? (
              <div className="pt-bb-empty">未在选中文本中找到可解析的英文单词或短语</div>
            ) : (
              <>
                <div className="pt-bb-chips">
                  {state.chips.map((chip, idx) => (
                    <motion.button
                      key={chip.id}
                      type="button"
                      className="pt-bb-chip"
                      data-kind={chip.kind}
                      data-target={chip.isTarget}
                      data-common={chip.isCommon}
                      data-active={chip.id === state.activeChipId}
                      initial={{ opacity: 0, scale: 0.76, y: 8 }}
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      whileHover={{ scale: 1.05 }}
                      whileTap={{ scale: 0.94 }}
                      transition={{
                        ...M3_SPRING_EXPRESSIVE,
                        delay: Math.min(idx * 0.015, 0.24),
                      }}
                      onClick={() => onSelectChip(chip)}
                    >
                      {chip.text}
                    </motion.button>
                  ))}
                </div>

                <div ref={detailScrollRef} className="pt-bb-detail">
                  {state.subWord && activeChip?.kind === 'phrase' && (
                    <button
                      type="button"
                      className="pt-bb-back-btn"
                      onClick={onBackToPhrase}
                    >
                      返回短语 · {activeChip.text}
                    </button>
                  )}

                  {state.detailLoading ? (
                    <div className="pt-loading">
                      <div className="pt-skeleton" style={{ width: '44%', height: 17 }} />
                      <div className="pt-skeleton pt-skeleton-lg" />
                    </div>
                  ) : !state.detail ? (
                    <div className="pt-bb-empty">
                      离线词典未收录 “{activeQueryWord}”
                    </div>
                  ) : state.detail.kind === 'phrase' ? (
                    <motion.div
                      key={`bb-phrase-${state.detail.key}`}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, ease: M3_EASE_DECELERATE }}
                    >
                      <div className="pt-header">
                        <div className="pt-word-block">
                          <div className="pt-word-row">
                            <span className="pt-word">{state.detail.matchedText}</span>
                            {state.detail.display.toLowerCase() !==
                              state.detail.matchedText.toLowerCase() && (
                              <span className="pt-lemma">{state.detail.display}</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="pt-senses">
                        {state.detail.translations.map((tr, idx) =>
                          idx === 0 ? (
                            <div key={`${tr.meaning}-${idx}`} className="pt-sense-best">
                              <div className="pt-best-badge">
                                <SparklesIcon size={11} />
                                <span>短语解析</span>
                              </div>
                              <div className="pt-sense-line">
                                <span>{tr.meaning}</span>
                              </div>
                              {(tr.exampleEn || tr.exampleCn) && (
                                <div className="pt-example">
                                  {tr.exampleEn && (
                                    <div className="pt-example-en">{tr.exampleEn}</div>
                                  )}
                                  {tr.exampleCn && (
                                    <div className="pt-example-cn">{tr.exampleCn}</div>
                                  )}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div key={`${tr.meaning}-${idx}`} className="pt-sense-other">
                              <div className="pt-sense-line">
                                <span>{tr.meaning}</span>
                              </div>
                            </div>
                          ),
                        )}
                      </div>

                      {(() => {
                        const wordsInPhrase = Array.from(
                          new Set(
                            (state.detail.matchedText.match(/[A-Za-z][A-Za-z'-]{1,28}/g) ?? []),
                          ),
                        );
                        if (wordsInPhrase.length === 0) return null;
                        return (
                          <div className="pt-bb-subwords">
                            <div className="pt-inner-title">点击单独查看短语内单词</div>
                            <div className="pt-bb-subwords-row">
                              {wordsInPhrase.map((w) => (
                                <button
                                  key={w}
                                  type="button"
                                  className="pt-bb-subword-btn"
                                  onClick={() => onInspectSubWord(w)}
                                >
                                  {w}
                                </button>
                              ))}
                            </div>
                          </div>
                        );
                      })()}

                      <div className="pt-footer">
                        <div className="pt-exam-tags">
                          {state.detail.tags.slice(0, 4).map((tag) => (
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
                          onClick={() => {
                            if (state.detail?.kind === 'phrase') {
                              onMarkKnown(state.detail.key, 'phrase');
                            }
                          }}
                        >
                          <CheckCircleIcon size={13} />
                          <span>已认识</span>
                        </motion.button>
                      </div>
                    </motion.div>
                  ) : (
                    <motion.div
                      key={`bb-word-${state.detail.lemma}`}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, ease: M3_EASE_DECELERATE }}
                    >
                      <div className="pt-header">
                        <div className="pt-word-block">
                          <div className="pt-word-row">
                            <span className="pt-word">{state.detail.word}</span>
                            {state.detail.lemma !== state.detail.word.toLowerCase() && (
                              <span className="pt-lemma">{state.detail.lemma}</span>
                            )}
                          </div>
                          {state.detail.phonetic && (
                            <div className="pt-phonetic">/{state.detail.phonetic}/</div>
                          )}
                        </div>
                      </div>

                      <div className="pt-chips">
                        <span className="pt-chip">{state.detail.detectedPosLabel}</span>
                        {state.detail.inflectionLabel && (
                          <span className="pt-chip pt-chip-inflection">
                            {state.detail.inflectionLabel}
                          </span>
                        )}
                        {state.detail.domain !== 'general' && (
                          <span className="pt-chip pt-chip-tertiary">
                            {state.detail.domainLabel}
                          </span>
                        )}
                      </div>

                      <div className="pt-senses">
                        {state.detail.senses.map((sense, idx) =>
                          sense.isBest ? (
                            <div key={`${sense.posLabel}-${idx}`} className="pt-sense-best">
                              <div className="pt-best-badge">
                                <SparklesIcon size={11} />
                                <span>当前语境最可能</span>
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
                            </div>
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

                      {state.detail.rootWord && (
                        <div className="pt-root-box">
                          <div className="pt-root-head">
                            <span className="pt-root-label">派生自</span>
                            <span className="pt-root-word">{state.detail.rootWord.word}</span>
                            {state.detail.rootWord.phonetic && (
                              <span className="pt-root-phonetic">
                                /{state.detail.rootWord.phonetic}/
                              </span>
                            )}
                            {state.detail.rootWord.posLabel && (
                              <span className="pt-pos-tag">{state.detail.rootWord.posLabel}</span>
                            )}
                          </div>
                          <div className="pt-root-meaning">{state.detail.rootWord.meaning}</div>
                        </div>
                      )}

                      <div className="pt-footer">
                        <div className="pt-exam-tags">
                          {state.detail.tags.slice(0, 4).map((tag) => (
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
                          onClick={() => {
                            if (state.detail?.kind === 'word') {
                              onMarkKnown(state.detail.lemma, 'word');
                            }
                          }}
                        >
                          <CheckCircleIcon size={13} />
                          <span>已认识</span>
                        </motion.button>
                      </div>
                    </motion.div>
                  )}

                  {bingWebEnabled && activeQueryWord && !state.detailLoading && (
                    <div ref={webSentinelRef} className="pt-bb-web-section">
                      <div className="pt-bb-web-head">
                        <span className="pt-bb-web-title">
                          <SparklesIcon size={12} />
                          <span>网络释义</span>
                        </span>
                        <span className="pt-bb-web-badge">必应词典</span>
                      </div>

                      {state.bingStatus === 'loading' && (
                        <M3LoadingIndicator size={36} label="正在获取必应网络释义…" />
                      )}

                      {state.bingStatus === 'idle' && (
                        <div className="pt-bb-web-hint">向下滑动加载网络释义</div>
                      )}

                      {state.bingStatus === 'error' && (
                        <div className="pt-bb-web-hint">
                          <span>网络释义暂时不可用</span>
                          <button
                            type="button"
                            className="pt-bb-retry-btn"
                            onClick={() => onRequestBingWeb(activeQueryWord)}
                          >
                            重试
                          </button>
                        </div>
                      )}

                      {state.bingStatus === 'done' &&
                        (!state.bingData ||
                          (state.bingData.summary.length === 0 &&
                            state.bingData.entries.length === 0)) && (
                          <div className="pt-bb-web-hint">必应词典暂无该词的网络释义</div>
                        )}

                      {state.bingStatus === 'done' && state.bingData && (
                        <motion.div
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.24, ease: M3_EASE_DECELERATE }}
                          style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                        >
                          {state.bingData.summary.length > 0 && (
                            <div className="pt-bb-web-pills">
                              {state.bingData.summary.map((item, idx) => (
                                <span key={`${item}-${idx}`} className="pt-bb-web-pill">
                                  {item}
                                </span>
                              ))}
                            </div>
                          )}
                          {state.bingData.entries.map((entry, idx) => (
                            <div key={`${entry.meaning}-${idx}`} className="pt-bb-web-item">
                              <div className="pt-bb-web-meaning">{entry.meaning}</div>
                              {entry.context && (
                                <div className="pt-bb-web-ctx">{entry.context}</div>
                              )}
                            </div>
                          ))}
                        </motion.div>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

