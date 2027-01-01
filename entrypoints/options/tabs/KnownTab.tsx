import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { DeleteIcon, SearchIcon } from '../../../components/Icons';
import { M3_SPRING_EXPRESSIVE } from '../../../lib/motion';
import type { UserSettings } from '../../../lib/types';
import controls from '../styles/controls.module.css';
import layout from '../styles/layout.module.css';
import panels from '../styles/panels.module.css';

interface KnownTabProps {
  knownWords: string[];
  knownPhrases: string[];
  onPatchSettings: (patch: Partial<UserSettings>) => void;
}

export function KnownTab({ knownWords, knownPhrases, onPatchSettings }: KnownTabProps) {
  const [knownSearch, setKnownSearch] = useState('');

  const totalKnownCount = knownWords.length + knownPhrases.length;

  const filteredKnown = useMemo(() => {
    const q = knownSearch.trim().toLowerCase();
    const wordItems = knownWords.map((text) => ({ text, kind: 'word' as const }));
    const phraseItems = knownPhrases.map((text) => ({ text, kind: 'phrase' as const }));
    const combined = [...phraseItems, ...wordItems].sort((a, b) => a.text.localeCompare(b.text));
    if (!q) return combined;
    return combined.filter((item) => item.text.includes(q));
  }, [knownWords, knownPhrases, knownSearch]);

  function removeKnownItem(text: string, kind: 'word' | 'phrase') {
    if (kind === 'phrase') {
      onPatchSettings({
        knownPhrases: knownPhrases.filter((p) => p !== text),
      });
      return;
    }
    onPatchSettings({
      knownWords: knownWords.filter((w) => w !== text),
    });
  }

  function clearKnownWords() {
    onPatchSettings({ knownWords: [], knownPhrases: [] });
  }

  return (
    <>
      <h1 className={layout.heading}>已认识词库</h1>
      <p className={layout.desc}>
        你在悬浮卡片上点过“已认识”的单词和短语会收在这里，不再于网页中标出。
      </p>

      <div className="m3-card">
        <div className={controls.inputRow}>
          <div className={controls.searchWrap}>
            <SearchIcon size={18} />
            <input
              type="text"
              className={controls.input}
              placeholder="搜索已认识的单词或短语"
              value={knownSearch}
              onChange={(e) => setKnownSearch(e.target.value)}
            />
          </div>
          {totalKnownCount > 0 && (
            <motion.button
              type="button"
              className="m3-btn-danger"
              whileTap={{ scale: 0.96 }}
              onClick={clearKnownWords}
            >
              清空全部
            </motion.button>
          )}
        </div>

        {filteredKnown.length === 0 ? (
          <div className={controls.emptyState}>
            {totalKnownCount === 0 ? '还没有标记过已认识的单词或短语。' : '没有找到匹配的结果。'}
          </div>
        ) : (
          <div className={panels.knownGrid}>
            <AnimatePresence>
              {filteredKnown.map((item) => (
                <motion.span
                  key={`${item.kind}-${item.text}`}
                  layout
                  className={panels.knownChip}
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.85 }}
                  transition={M3_SPRING_EXPRESSIVE}
                >
                  <span>{item.kind === 'phrase' ? `短语 · ${item.text}` : item.text}</span>
                  <button
                    type="button"
                    className={panels.knownChipRemove}
                    title="恢复高亮"
                    onClick={() => removeKnownItem(item.text, item.kind)}
                  >
                    <DeleteIcon size={14} />
                  </button>
                </motion.span>
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>
    </>
  );
}
