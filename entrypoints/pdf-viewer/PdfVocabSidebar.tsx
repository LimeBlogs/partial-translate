import { motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { CheckCircleIcon, SparklesIcon } from '../../components/Icons';
import { M3LoadingIndicator } from '../../components/M3LoadingIndicator';
import type { LookupRubyBatchResponse, RubyBatchItem } from '../../lib/messages';
import { M3_EASE_DECELERATE, M3_SPRING_EXPRESSIVE } from '../../lib/motion';
import type { DomainId, RubyGloss } from '../../lib/types';
import { extractPdfSentenceForElement } from './pdfContext';

export interface PdfVocabEntry {
  id: string;
  kind: 'word' | 'phrase';
  key: string;
  text: string;
  count: number;
  elements: HTMLElement[];
}

interface PdfVocabSidebarProps {
  currentPage: number;
  refreshTick: number;
  highlightEnabled: boolean;
  hostname: string;
  domain: DomainId;
  onMarkKnown: (id: string, kind: 'word' | 'phrase') => void;
}

export function PdfVocabSidebar({
  currentPage,
  refreshTick,
  highlightEnabled,
  hostname,
  domain,
  onMarkKnown,
}: PdfVocabSidebarProps) {
  const [entries, setEntries] = useState<PdfVocabEntry[]>([]);
  const [glossMap, setGlossMap] = useState<Record<string, RubyGloss>>({});
  const [loading, setLoading] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const glossCacheRef = useRef<Map<string, RubyGloss>>(new Map());
  const focusedElementsRef = useRef<HTMLElement[]>([]);
  const reqSeqRef = useRef(0);

  function clearFocusedElements() {
    for (const el of focusedElementsRef.current) {
      el.classList.remove('pt-pdf-vocab-focus');
    }
    focusedElementsRef.current = [];
  }

  useEffect(() => {
    return () => {
      clearFocusedElements();
    };
  }, []);

  useEffect(() => {
    clearFocusedElements();
    setHoveredId(null);

    if (!highlightEnabled) {
      setEntries([]);
      setLoading(false);
      return;
    }

    const pageEl = document.querySelector<HTMLElement>(
      `.pdf-page-shell[data-page-number="${currentPage}"] .textLayer`,
    );
    if (!pageEl) {
      setEntries([]);
      setLoading(false);
      return;
    }

    const marks = Array.from(
      pageEl.querySelectorAll<HTMLElement>('span.pt-word-mark, span.pt-phrase-mark'),
    );
    const grouped = new Map<string, PdfVocabEntry>();

    for (const mark of marks) {
      const phraseKey = mark.dataset.ptPhrase;
      const kind: 'word' | 'phrase' = phraseKey ? 'phrase' : 'word';
      const key = (phraseKey ?? mark.dataset.ptLemma ?? mark.textContent ?? '').toLowerCase();
      if (!key) continue;
      const id = `${kind}:${key}`;
      const existing = grouped.get(id);
      if (existing) {
        existing.count += 1;
        existing.elements.push(mark);
      } else {
        grouped.set(id, {
          id,
          kind,
          key,
          text: (mark.dataset.ptWord ?? mark.textContent ?? key).trim(),
          count: 1,
          elements: [mark],
        });
      }
    }

    const list = Array.from(grouped.values());
    setEntries(list);

    if (list.length === 0) {
      setLoading(false);
      return;
    }

    const nextGloss: Record<string, RubyGloss> = {};
    const toFetch: RubyBatchItem[] = [];

    for (const item of list) {
      const cacheKey = `${hostname}\0${item.id}`;
      const cached = glossCacheRef.current.get(cacheKey);
      if (cached) {
        nextGloss[item.id] = cached;
        continue;
      }
      const firstEl = item.elements[0];
      const ctx = firstEl ? extractPdfSentenceForElement(firstEl) : { sentence: item.text, charOffset: 0 };
      toFetch.push({
        id: item.id,
        kind: item.kind,
        text: item.text,
        key: item.key,
        sentence: ctx.sentence,
        charOffset: ctx.charOffset,
      });
    }

    setGlossMap(nextGloss);
    if (toFetch.length === 0) {
      setLoading(false);
      return;
    }

    const seq = ++reqSeqRef.current;
    setLoading(true);
    void browser.runtime
      .sendMessage({
        type: 'LOOKUP_RUBY_BATCH',
        domain,
        hostname,
        items: toFetch,
      })
      .then((raw) => {
        if (seq !== reqSeqRef.current) return;
        const res = raw as LookupRubyBatchResponse | undefined;
        const results = res?.results ?? {};
        const merged = { ...nextGloss };
        for (const [id, gloss] of Object.entries(results)) {
          glossCacheRef.current.set(`${hostname}\0${id}`, gloss);
          merged[id] = gloss;
        }
        setGlossMap(merged);
        setLoading(false);
      })
      .catch(() => {
        if (seq === reqSeqRef.current) {
          setLoading(false);
        }
      });
  }, [currentPage, refreshTick, highlightEnabled, hostname, domain]);

  function handleHoverEntry(entry: PdfVocabEntry | null) {
    clearFocusedElements();
    if (!entry) {
      setHoveredId(null);
      return;
    }
    setHoveredId(entry.id);
    const live = entry.elements.filter((el) => el.isConnected);
    for (const el of live) {
      el.classList.add('pt-pdf-vocab-focus');
    }
    focusedElementsRef.current = live;
  }

  function handleLocateEntry(entry: PdfVocabEntry) {
    const first = entry.elements.find((el) => el.isConnected);
    if (!first) return;
    first.scrollIntoView({ behavior: 'smooth', block: 'center' });
    handleHoverEntry(entry);
  }

  return (
    <aside className="pdf-vocab-sidebar" data-pt-ignore="true">
      <div className="pdf-vocab-head">
        <div className="pdf-vocab-head-title">
          <SparklesIcon size={14} />
          <span>第 {currentPage} 页生词</span>
        </div>
        <span className="pdf-vocab-count">{entries.length} 项</span>
      </div>

      <div className="pdf-vocab-list">
        {!highlightEnabled ? (
          <div className="pdf-vocab-empty">当前已关闭生词高亮，请在顶栏开启后查看</div>
        ) : loading && entries.length > 0 && Object.keys(glossMap).length === 0 ? (
          <div className="pdf-vocab-loading">
            <M3LoadingIndicator size={32} label="正在整理本页生词…" />
          </div>
        ) : entries.length === 0 ? (
          <div className="pdf-vocab-empty">当前页暂无需要标注的生词或短语</div>
        ) : (
          entries.map((entry) => {
            const gloss = glossMap[entry.id];
            return (
              <motion.div
                key={entry.id}
                className="pdf-vocab-item"
                data-active={hoveredId === entry.id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.16, ease: M3_EASE_DECELERATE }}
                onMouseEnter={() => handleHoverEntry(entry)}
                onMouseLeave={() => handleHoverEntry(null)}
                onClick={() => handleLocateEntry(entry)}
              >
                <div className="pdf-vocab-item-main">
                  <div className="pdf-vocab-item-top">
                    <span className="pdf-vocab-word">{entry.text}</span>
                    {entry.kind === 'phrase' && <span className="pdf-vocab-tag">短语</span>}
                    {entry.count > 1 && <span className="pdf-vocab-times">×{entry.count}</span>}
                  </div>
                  <div className="pdf-vocab-gloss">
                    {gloss?.pos && <span className="pdf-vocab-pos">{gloss.pos}</span>}
                    <span>{gloss?.gloss || '…'}</span>
                  </div>
                </div>
                <motion.button
                  type="button"
                  className="pdf-vocab-known-btn"
                  title="标记为已认识"
                  whileTap={{ scale: 0.9 }}
                  transition={M3_SPRING_EXPRESSIVE}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleHoverEntry(null);
                    onMarkKnown(entry.key, entry.kind);
                  }}
                >
                  <CheckCircleIcon size={16} />
                </motion.button>
              </motion.div>
            );
          })
        )}
      </div>
    </aside>
  );
}
