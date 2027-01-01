import { motion } from 'motion/react';
import { SparklesIcon } from '../../components/Icons';
import { M3LoadingIndicator } from '../../components/M3LoadingIndicator';
import { M3_SPRING_EXPRESSIVE } from '../../lib/motion';
import type { LlmPageStatus } from '../../lib/types';
import type { PopupTipBinder } from './PopupTooltip';

export type PopupLlmAction =
  | 'LLM_START_PAGE'
  | 'LLM_RETRANSLATE_PAGE'
  | 'LLM_PAUSE_PAGE'
  | 'LLM_TOGGLE_VISIBILITY'
  | 'LLM_RESTORE_PAGE';

interface PopupLlmSectionProps {
  model: string;
  configured: boolean;
  llmStatus: LlmPageStatus;
  bindTip: PopupTipBinder;
  onAction: (type: PopupLlmAction) => void;
  onOpenOptions: () => void;
}

export function PopupLlmSection({
  model,
  configured,
  llmStatus,
  bindTip,
  onAction,
  onOpenOptions,
}: PopupLlmSectionProps) {
  const llmPct =
    llmStatus.total > 0 ? Math.min(100, Math.round((llmStatus.done / llmStatus.total) * 100)) : 0;

  const mainLlmLabel =
    llmStatus.status === 'paused'
      ? '继续翻译'
      : llmStatus.status === 'error' && llmStatus.done > 0
        ? '继续重试'
        : llmStatus.status === 'done'
          ? (llmStatus.failed ?? 0) > 0
            ? '补翻漏句'
            : '翻新'
          : '翻译当前页';

  const mainLlmTip =
    llmStatus.status === 'paused'
      ? '从刚才暂停的位置继续翻译剩下的句子'
      : llmStatus.status === 'error' && llmStatus.done > 0
        ? '保留已翻好的内容，重新尝试翻译失败或剩余的句子'
        : llmStatus.status === 'done'
          ? (llmStatus.failed ?? 0) > 0
            ? '只补翻刚才遗漏的句子，并顺带翻译新出现的内容'
            : '只翻译网页新弹出的菜单或刚加载的新内容，已翻过的不会重翻'
          : '用大模型逐句翻译网页正文，已缓存过的句子直接秒出';

  return (
    <div className="popup-llm-box">
      <div className="popup-llm-head">
        <div
          className="popup-llm-title"
          {...bindTip('非局部翻译', '用大模型逐句翻译整页正文，短按钮和词组继续交给离线词典')}
        >
          <SparklesIcon size={14} />
          <span>非局部翻译</span>
        </div>
        {configured && (
          <span className="popup-llm-model" {...bindTip('当前模型', model)}>
            {model}
          </span>
        )}
      </div>

      {!configured ? (
        <motion.button
          type="button"
          className="m3-btn-tonal popup-full-btn"
          whileTap={{ scale: 0.97 }}
          transition={M3_SPRING_EXPRESSIVE}
          onClick={onOpenOptions}
        >
          <span>去设置页配置大模型</span>
        </motion.button>
      ) : (
        <>
          {llmStatus.status === 'running' && (
            <div className="popup-llm-progress">
              <div className="popup-llm-progress-row">
                <div className="popup-llm-loader-wrap">
                  <M3LoadingIndicator size={22} />
                  <span>
                    正在翻译 {llmStatus.done} / {llmStatus.total} 句
                  </span>
                </div>
                <span className="popup-llm-pct">{llmPct}%</span>
              </div>
              <div className="popup-llm-track">
                <div className="popup-llm-fill" style={{ width: `${llmPct}%` }} />
              </div>
            </div>
          )}

          {llmStatus.status === 'paused' && (
            <div className="popup-llm-meta">
              已暂停 · 已完成 {llmStatus.done} / {llmStatus.total} 句
            </div>
          )}

          {llmStatus.status === 'done' && (
            <div className="popup-llm-meta">
              {(llmStatus.failed ?? 0) > 0
                ? `已完成 ${llmStatus.done} / ${llmStatus.total} 句 · ${llmStatus.failed} 句未翻`
                : `已完成本页 ${llmStatus.done} 句翻译`}
            </div>
          )}

          {llmStatus.status === 'error' && llmStatus.done > 0 && (
            <div className="popup-llm-meta">
              已完成 {llmStatus.done} / {llmStatus.total} 句
            </div>
          )}

          {llmStatus.status === 'error' && llmStatus.error && (
            <div className="popup-llm-error">{llmStatus.error}</div>
          )}

          <div className="popup-llm-actions">
            {(llmStatus.status === 'idle' ||
              llmStatus.status === 'error' ||
              llmStatus.status === 'paused' ||
              llmStatus.status === 'done') && (
              <motion.button
                type="button"
                className="m3-btn-filled popup-llm-main-btn"
                whileTap={{ scale: 0.97 }}
                transition={M3_SPRING_EXPRESSIVE}
                {...bindTip(mainLlmLabel, mainLlmTip)}
                onClick={() => onAction('LLM_START_PAGE')}
              >
                <span>{mainLlmLabel}</span>
              </motion.button>
            )}

            {llmStatus.status === 'running' && (
              <motion.button
                type="button"
                className="m3-btn-tonal popup-llm-main-btn"
                whileTap={{ scale: 0.97 }}
                transition={M3_SPRING_EXPRESSIVE}
                {...bindTip('暂停', '暂停当前翻译，已经翻出来的译文会保留在页面上')}
                onClick={() => onAction('LLM_PAUSE_PAGE')}
              >
                <span>暂停</span>
              </motion.button>
            )}

            {(llmStatus.status === 'done' ||
              llmStatus.status === 'paused' ||
              llmStatus.status === 'error') &&
              llmStatus.done > 0 && (
                <>
                  <motion.button
                    type="button"
                    className="m3-btn-tonal"
                    whileTap={{ scale: 0.97 }}
                    transition={M3_SPRING_EXPRESSIVE}
                    {...bindTip(
                      llmStatus.hidden ? '显示译文' : '隐藏译文',
                      llmStatus.hidden
                        ? '重新展开刚刚隐藏的中文译文'
                        : '暂时收起所有中文译文方便看原文，不会清空结果',
                    )}
                    onClick={() => onAction('LLM_TOGGLE_VISIBILITY')}
                  >
                    <span>{llmStatus.hidden ? '显示译文' : '隐藏译文'}</span>
                  </motion.button>
                  <motion.button
                    type="button"
                    className="m3-btn-tonal"
                    whileTap={{ scale: 0.97 }}
                    transition={M3_SPRING_EXPRESSIVE}
                    {...bindTip('强制重翻', '跳过本地缓存，清空当前译文并让大模型整页重新翻译')}
                    onClick={() => onAction('LLM_RETRANSLATE_PAGE')}
                  >
                    <span>强制重翻</span>
                  </motion.button>
                </>
              )}

            {llmStatus.status !== 'idle' && (
              <motion.button
                type="button"
                className="m3-btn-surface"
                whileTap={{ scale: 0.97 }}
                transition={M3_SPRING_EXPRESSIVE}
                {...bindTip('还原', '移除本页所有大模型译文，恢复网页原本的离线生词高亮')}
                onClick={() => onAction('LLM_RESTORE_PAGE')}
              >
                <span>还原</span>
              </motion.button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
