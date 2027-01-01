import { AnimatePresence, motion } from 'motion/react';
import { useState } from 'react';
import { AddIcon, DeleteIcon } from '../../../components/Icons';
import { M3_SPRING_EXPRESSIVE } from '../../../lib/motion';
import { normalizeHostname } from '../../../lib/storage';
import type { UserSettings } from '../../../lib/types';
import controls from '../styles/controls.module.css';
import layout from '../styles/layout.module.css';

interface BlacklistTabProps {
  blacklist: string[];
  onPatchSettings: (patch: Partial<UserSettings>) => void;
}

export function BlacklistTab({ blacklist, onPatchSettings }: BlacklistTabProps) {
  const [domainInput, setDomainInput] = useState('');

  function addBlacklistDomain() {
    const clean = normalizeHostname(domainInput);
    if (!clean) return;
    if (!blacklist.includes(clean)) {
      onPatchSettings({
        blacklist: [...blacklist, clean],
      });
    }
    setDomainInput('');
  }

  function removeBlacklistDomain(host: string) {
    onPatchSettings({
      blacklist: blacklist.filter((item) => item !== host),
    });
  }

  return (
    <>
      <h1 className={layout.heading}>网站黑名单</h1>
      <p className={layout.desc}>加入黑名单的网站将自动关闭高亮和悬浮翻译，子域名也会一并跳过。</p>

      <div className="m3-card">
        <form
          className={controls.inputRow}
          onSubmit={(e) => {
            e.preventDefault();
            addBlacklistDomain();
          }}
        >
          <input
            type="text"
            className={controls.input}
            placeholder="输入域名，例如 github.com"
            value={domainInput}
            onChange={(e) => setDomainInput(e.target.value)}
          />
          <motion.button
            type="submit"
            className="m3-btn-filled"
            whileTap={{ scale: 0.96 }}
            transition={M3_SPRING_EXPRESSIVE}
          >
            <AddIcon size={16} />
            <span>添加</span>
          </motion.button>
        </form>

        {blacklist.length === 0 ? (
          <div className={controls.emptyState}>
            黑名单目前是空的，所有网页默认都会开启局部翻译。
          </div>
        ) : (
          <div className={controls.listStack}>
            <AnimatePresence>
              {blacklist.map((host) => (
                <motion.div
                  key={host}
                  layout
                  className={controls.listItem}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.94 }}
                  transition={M3_SPRING_EXPRESSIVE}
                >
                  <span className={controls.listItemText}>{host}</span>
                  <button
                    type="button"
                    className={controls.iconBtn}
                    title="移出黑名单"
                    onClick={() => removeBlacklistDomain(host)}
                  >
                    <DeleteIcon size={17} />
                  </button>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>
    </>
  );
}
