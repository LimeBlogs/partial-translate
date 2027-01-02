import { motion } from 'motion/react';
import { useLayoutEffect, useRef, useState } from 'react';
import { RefreshIcon, SettingsIcon, SparklesIcon, TranslateIcon } from '../../components/Icons';
import { M3LoadingIndicator } from '../../components/M3LoadingIndicator';
import { M3_EASE_DECELERATE } from '../../lib/motion';
import type { PdfPageParagraph } from './pdfContext';
import type { PdfPageTranslationState } from './usePdfBilingual';

const EMPTY_PARAGRAPHS: PdfPageParagraph[] = [];
const EMPTY_TRANSLATIONS: Record<string, string> = {};

interface PdfTranslationPageProps {
  pageNumber: number;
  width: number;
  minHeight: number;
  state?: PdfPageTranslationState;
  llmConfigured: boolean;
  hoveredParagraphId: string | null;
  onHoverParagraph: (paragraph: PdfPageParagraph | null) => void;
  onTranslatePage: (pageNumber: number, force?: boolean) => void;
  onOpenLlmSettings: () => void;
}

export function PdfTranslationPage({
  pageNumber,
  width,
  minHeight,
  state,
  llmConfigured,
  hoveredParagraphId,
  onHoverParagraph,
  onTranslatePage,
  onOpenLlmSettings,
}: PdfTranslationPageProps) {
  const blockRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const [positions, setPositions] = useState<Record<string, number>>({});
  const [contentHeight, setContentHeight] = useState<number>(minHeight);

  const paragraphs = state?.paragraphs ?? EMPTY_PARAGRAPHS;
  const translations = state?.translations ?? EMPTY_TRANSLATIONS;
  const status = state?.status ?? 'idle';

  const translatableTotal = paragraphs.reduce((acc, p) => acc + (p.mergedIntoPrev ? 0 : 1), 0);
  const translatedCount = paragraphs.reduce(
    (acc, p) => acc + (!p.mergedIntoPrev && translations[p.id] ? 1 : 0),
    0,
  );

  useLayoutEffect(() => {
    if (paragraphs.length === 0) {
      setPositions((prev) => (Object.keys(prev).length === 0 ? prev : {}));
      setContentHeight((prev) => (prev === minHeight ? prev : minHeight));
      return;
    }

    const padTop = 36;
    const gap = 4;
    const nextPos: Record<string, number> = {};
    let cursorY = padTop;

    for (const para of paragraphs) {
      const targetY = Math.max(padTop, Math.round(para.topRatio * minHeight));
      const y = Math.max(targetY, cursorY);
      nextPos[para.id] = y;
      const el = blockRefs.current.get(para.id);
      const h =
        el?.offsetHeight ?? Math.max(36, Math.round((para.bottomRatio - para.topRatio) * minHeight));
      cursorY = y + h + gap;
    }

    const nextHeight = Math.max(minHeight, cursorY + 20);
    setPositions((prev) => {
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(nextPos);
      if (
        prevKeys.length === nextKeys.length &&
        nextKeys.every((k) => prev[k] === nextPos[k])
      ) {
        return prev;
      }
      return nextPos;
    });
    setContentHeight((prev) => (prev === nextHeight ? prev : nextHeight));
  }, [paragraphs, translations, minHeight, width]);

  return (
    <div
      className="pdf-trans-page"
      data-pt-ignore="true"
      style={{
        width,
        minHeight: contentHeight,
      }}
    >
      <div className="pdf-trans-page-bar">
        <span className="pdf-trans-page-tag">
          <TranslateIcon size={12} />
          <span>第 {pageNumber} 页译文</span>
          {translatableTotal > 0 && (
            <span className="pdf-trans-page-stat">
              {translatedCount} / {translatableTotal} 段
            </span>
          )}
        </span>

        {llmConfigured && status !== 'extracting' && status !== 'translating' && (
          <button
            type="button"
            className="pdf-trans-mini-btn"
            onClick={() => onTranslatePage(pageNumber, status === 'done')}
          >
            <RefreshIcon size={12} />
            <span>{status === 'done' ? '重翻此页' : '翻译此页'}</span>
          </button>
        )}
      </div>

      {!llmConfigured ? (
        <div className="pdf-trans-center">
          <div className="pdf-trans-empty-title">尚未配置大模型</div>
          <div className="pdf-trans-empty-desc">
            前往设置页填写接口地址与模型名称，即可开启 PDF 双栏对照翻译
          </div>
          <button type="button" className="m3-btn-filled" onClick={onOpenLlmSettings}>
            <SettingsIcon size={15} />
            <span>前往大模型设置</span>
          </button>
        </div>
      ) : status === 'idle' ? (
        <div className="pdf-trans-center">
          <div className="pdf-trans-empty-desc">点击下方按钮翻译本页，或使用顶栏连续翻译</div>
          <button
            type="button"
            className="m3-btn-tonal"
            onClick={() => onTranslatePage(pageNumber, false)}
          >
            <SparklesIcon size={15} />
            <span>翻译第 {pageNumber} 页</span>
          </button>
        </div>
      ) : status === 'extracting' ? (
        <div className="pdf-trans-center">
          <M3LoadingIndicator size={36} label="正在提取本页段落…" />
        </div>
      ) : status === 'done' && paragraphs.length === 0 ? (
        <div className="pdf-trans-center">
          <div className="pdf-trans-empty-desc">本页未检测到需要翻译的英文正文</div>
        </div>
      ) : status === 'translating' && translatedCount === 0 ? (
        <div className="pdf-trans-center">
          <M3LoadingIndicator size={36} label={`正在翻译第 ${pageNumber} 页…`} />
        </div>
      ) : (
        <>
          {status === 'error' && state?.error && (
            <div className="pdf-trans-error-banner">
              <span>{state.error}</span>
              <button
                type="button"
                className="pdf-trans-mini-btn"
                onClick={() => onTranslatePage(pageNumber, false)}
              >
                重试
              </button>
            </div>
          )}

          {paragraphs.map((para) => {
            const text = translations[para.id];
            const top = positions[para.id] ?? Math.max(36, Math.round(para.topRatio * minHeight));
            const isActive = hoveredParagraphId === para.id;

            return (
              <motion.div
                key={para.id}
                ref={(el) => {
                  if (el) blockRefs.current.set(para.id, el);
                  else blockRefs.current.delete(para.id);
                }}
                className="pdf-trans-block"
                data-heading={para.isHeading}
                data-active={isActive}
                data-pending={!text}
                style={{ top }}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.2, ease: M3_EASE_DECELERATE }}
                onMouseEnter={() => onHoverParagraph(para)}
                onMouseLeave={() => onHoverParagraph(null)}
              >
                {para.mergedIntoPrev ? (
                  <span className="pdf-trans-merged-hint">↑ 承接上页末尾译文</span>
                ) : text ? (
                  text
                ) : status === 'translating' ? (
                  <span className="pdf-trans-skeleton" />
                ) : (
                  <span className="pdf-trans-missing">暂未译出</span>
                )}
              </motion.div>
            );
          })}
        </>
      )}
    </div>
  );
}
