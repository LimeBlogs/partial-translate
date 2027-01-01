import { AnimatePresence, motion } from 'motion/react';
import { CheckCircleIcon } from '../../../components/Icons';
import { M3Switch } from '../../../components/M3Switch';
import type { DictCountsResponse } from '../../../lib/messages';
import { M3_EASE_DECELERATE, M3_SPRING_EXPRESSIVE } from '../../../lib/motion';
import {
  EXAM_TAG_META,
  type ExamTag,
  type PosEngine,
  type RubyRenderMode,
  type UserSettings,
} from '../../../lib/types';
import layout from '../styles/layout.module.css';
import panels from '../styles/panels.module.css';

interface VocabTabProps {
  settings: UserSettings;
  counts: DictCountsResponse | null;
  onPatchSettings: (patch: Partial<UserSettings>) => void;
}

export function VocabTab({ settings, counts, onPatchSettings }: VocabTabProps) {
  function toggleTag(tag: ExamTag) {
    const exists = settings.selectedTags.includes(tag);
    const nextTags = exists
      ? settings.selectedTags.filter((t) => t !== tag)
      : [...settings.selectedTags, tag];
    onPatchSettings({ selectedTags: nextTags });
  }

  return (
    <>
      <h1 className={layout.heading}>词库等级</h1>
      <p className={layout.desc}>勾选你想在网页上自动高亮的词库范围，系统会自动匹配。</p>

      <div className={layout.stack}>
        <div
          className="m3-card"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
          }}
        >
          <div>
            <div className={layout.cardTitle}>短语匹配</div>
            <div className={layout.cardSub} style={{ marginBottom: 0 }}>
              以虚线标出并展示例句和短语内目标词。
            </div>
          </div>
          <M3Switch
            checked={settings.phraseEnabled}
            onChange={(phraseEnabled) => onPatchSettings({ phraseEnabled })}
            ariaLabel="短语匹配开关"
          />
        </div>

        <div
          className="m3-card"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
          }}
        >
          <div>
            <div className={layout.cardTitle}>划词翻译与大爆炸</div>
            <div className={layout.cardSub} style={{ marginBottom: 0 }}>
              选中英文后在右下角显示图标，鼠标悬浮自动大爆炸，过滤无关数字与符号并逐个查义。
            </div>
          </div>
          <M3Switch
            checked={settings.selectionEnabled}
            onChange={(selectionEnabled) => onPatchSettings({ selectionEnabled })}
            ariaLabel="划词大爆炸开关"
          />
        </div>

        <div className="m3-card">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
            }}
          >
            <div>
              <div className={layout.cardTitle}>悬浮标注模式</div>
              <div className={layout.cardSub} style={{ marginBottom: 0 }}>
                开启后在可视区域内的目标词和短语正上方直接悬浮显示词性与简短中文，不破坏原网页布局。
              </div>
            </div>
            <M3Switch
              checked={settings.rubyMode}
              onChange={(rubyMode) => onPatchSettings({ rubyMode })}
              ariaLabel="悬浮标注模式开关"
            />
          </div>
          <AnimatePresence initial={false}>
            {settings.rubyMode && (
              <motion.div
                key="ruby-render-mode-sub"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.24, ease: M3_EASE_DECELERATE }}
                style={{ overflow: 'hidden' }}
              >
                <div
                  style={{
                    marginTop: 14,
                    paddingTop: 14,
                    borderTop: '1px solid var(--md-sys-color-outline-variant)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div className={layout.cardTitle} style={{ fontSize: 13.5, marginBottom: 2 }}>
                      渲染方案
                    </div>
                    <div className={layout.cardSub} style={{ marginBottom: 0, fontSize: 12.5 }}>
                      {settings.rubyRenderMode === 'light'
                        ? '轻量模式内存占用极低，适合刷 X、信息流与长文章'
                        : 'Shadow DOM 样式更稳，复杂排版站点不易串样式'}
                    </div>
                  </div>
                  <div
                    className="m3-segmented"
                    style={{
                      gridTemplateColumns: 'repeat(2, 1fr)',
                      marginBottom: 0,
                      width: 'auto',
                      minWidth: 210,
                    }}
                  >
                    {(
                      [
                        { id: 'shadow', label: 'Shadow DOM' },
                        { id: 'light', label: '轻量模式' },
                      ] as Array<{ id: RubyRenderMode; label: string }>
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className="m3-segmented-btn"
                        data-active={settings.rubyRenderMode === opt.id}
                        onClick={() => onPatchSettings({ rubyRenderMode: opt.id })}
                      >
                        {settings.rubyRenderMode === opt.id && (
                          <motion.span
                            layoutId="options-ruby-render-pill"
                            className="m3-segmented-pill"
                            transition={M3_SPRING_EXPRESSIVE}
                          />
                        )}
                        <span>{opt.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div
          className="m3-card"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
          }}
        >
          <div>
            <div className={layout.cardTitle}>聚焦模式</div>
            <div className={layout.cardSub} style={{ marginBottom: 0 }}>
              开启后，鼠标悬浮某个词查看释义时自动隐藏同一句话内其他词的下划线和悬浮标注。
            </div>
          </div>
          <M3Switch
            checked={settings.focusMode}
            onChange={(focusMode) => onPatchSettings({ focusMode })}
            ariaLabel="聚焦模式开关"
          />
        </div>

        <div className="m3-card">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
            }}
          >
            <div>
              <div className={layout.cardTitle}>必应网络释义</div>
              <div className={layout.cardSub} style={{ marginBottom: 0 }}>
                仅在大爆炸卡片下滑或查到离线冷门词时，按需联网获取必应词典的网络释义与语境说明。
              </div>
            </div>
            <M3Switch
              checked={settings.bingWebEnabled}
              onChange={(bingWebEnabled) => onPatchSettings({ bingWebEnabled })}
              ariaLabel="必应网络释义开关"
            />
          </div>

          <AnimatePresence initial={false}>
            {settings.bingWebEnabled && (
              <motion.div
                key="broad-mode-sub"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.24, ease: M3_EASE_DECELERATE }}
                style={{ overflow: 'hidden' }}
              >
                <div
                  style={{
                    marginTop: 14,
                    paddingTop: 14,
                    borderTop: '1px solid var(--md-sys-color-outline-variant)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 16,
                  }}
                >
                  <div>
                    <div className={layout.cardTitle} style={{ fontSize: 14 }}>
                      大爆炸宽泛模式
                    </div>
                    <div className={layout.cardSub} style={{ marginBottom: 0 }}>
                      开启后不再限制离线词典必须收录，冷门词、专有名词及 GPT-4、Web3 等也能一起炸开查义；关闭则只保留本地词典能查到的词。
                    </div>
                  </div>
                  <M3Switch
                    checked={settings.bigBangBroadMode}
                    onChange={(bigBangBroadMode) => onPatchSettings({ bigBangBroadMode })}
                    ariaLabel="大爆炸宽泛模式开关"
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="m3-card">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
            }}
          >
            <div>
              <div className={layout.cardTitle}>离开单词立即收起词卡</div>
              <div className={layout.cardSub} style={{ marginBottom: 0 }}>
                开启后仅在光标停留在单词上时显示词卡，移入词卡区域不会保持显示，也不遮挡下方点击。
              </div>
            </div>
            <M3Switch
              checked={settings.strictHoverOnly}
              onChange={(strictHoverOnly) => onPatchSettings({ strictHoverOnly })}
              ariaLabel="离开单词立即收起词卡开关"
            />
          </div>
        </div>

        <div className="m3-card">
          <div className={layout.cardTitle}>语境词性引擎</div>
          <div className={layout.cardSub}>
            按需加载当前所选引擎，在后台单实例离线运行，切换后立即生效
          </div>
          <div className="m3-segmented" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
            {(
              [
                { id: 'perceptron', label: 'Averaged Perceptron · 精准' },
                { id: 'wink', label: 'wink-nlp · 轻量' },
              ] as Array<{ id: PosEngine; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="m3-segmented-btn"
                data-active={settings.posEngine === opt.id}
                onClick={() => onPatchSettings({ posEngine: opt.id })}
              >
                {settings.posEngine === opt.id && (
                  <motion.span
                    layoutId="options-pos-engine-pill"
                    className="m3-segmented-pill"
                    transition={M3_SPRING_EXPRESSIVE}
                  />
                )}
                <span>{opt.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="m3-card">
          <div className={layout.cardTitle}>快速方案</div>
          <div className={layout.cardSub}>一键切换常用学习阶段</div>
          <div className={panels.presetRow}>
            <motion.button
              type="button"
              className="m3-btn-tonal"
              whileTap={{ scale: 0.96 }}
              onClick={() => onPatchSettings({ selectedTags: ['cet4', 'cet6'] })}
            >
              四六级备考
            </motion.button>
            <motion.button
              type="button"
              className="m3-btn-tonal"
              whileTap={{ scale: 0.96 }}
              onClick={() => onPatchSettings({ selectedTags: ['cet6', 'ky', 'toefl', 'ielts'] })}
            >
              考研与留学
            </motion.button>
            <motion.button
              type="button"
              className="m3-btn-tonal"
              whileTap={{ scale: 0.96 }}
              onClick={() => onPatchSettings({ selectedTags: ['toefl', 'ielts', 'gre', 'adv'] })}
            >
              高阶原版阅读
            </motion.button>
          </div>

          <div className={panels.tagGrid}>
            {EXAM_TAG_META.map((item) => {
              const selected = settings.selectedTags.includes(item.id);
              return (
                <motion.button
                  key={item.id}
                  type="button"
                  className={panels.tagCard}
                  data-selected={selected}
                  whileHover={{ scale: 1.015 }}
                  whileTap={{ scale: 0.97 }}
                  transition={M3_SPRING_EXPRESSIVE}
                  onClick={() => toggleTag(item.id)}
                >
                  <div className={panels.tagCardTop}>
                    <span>{item.label}</span>
                    {selected && <CheckCircleIcon size={18} />}
                  </div>
                  <div className={panels.tagCardCount}>
                    {counts ? `约 ${counts[item.id].toLocaleString()} 词` : item.short}
                  </div>
                </motion.button>
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
}
