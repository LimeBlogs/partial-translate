import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { AutoModeIcon, MoonIcon, SunIcon } from '../../../components/Icons';
import { M3Switch } from '../../../components/M3Switch';
import { M3_SPRING_EXPRESSIVE } from '../../../lib/motion';
import {
  SEED_PRESETS,
  type CardAnimationStyle,
  type CardTriggerMode,
  type ColorSource,
  type QuickSearchShortcut,
  type ThemeMode,
  type UserSettings,
} from '../../../lib/types';
import controls from '../styles/controls.module.css';
import layout from '../styles/layout.module.css';
import panels from '../styles/panels.module.css';

interface AppearanceTabProps {
  settings: UserSettings;
  primaryHex: string;
  onPatchSettings: (patch: Partial<UserSettings>) => void;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(103, 80, 164, ${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function AppearanceTab({ settings, primaryHex, onPatchSettings }: AppearanceTabProps) {
  return (
    <>
      <h1 className={layout.heading}>外观与主题</h1>
      <p className={layout.desc}>支持自定义种子色或自动跟随当前网页的主色调。</p>

      <div className={layout.stack}>
        <div className="m3-card">
          <div className={layout.cardTitle}>明暗模式</div>
          <div className={layout.cardSub}>控制弹窗、设置页与网页悬浮卡片的深浅色</div>
          <div className="m3-segmented" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
            {(
              [
                { id: 'auto', label: '跟随系统', icon: <AutoModeIcon size={15} /> },
                { id: 'light', label: '浅色模式', icon: <SunIcon size={15} /> },
                { id: 'dark', label: '深色模式', icon: <MoonIcon size={15} /> },
              ] as Array<{ id: ThemeMode; label: string; icon: ReactNode }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="m3-segmented-btn"
                data-active={settings.themeMode === opt.id}
                onClick={() => onPatchSettings({ themeMode: opt.id })}
              >
                {settings.themeMode === opt.id && (
                  <motion.span
                    layoutId="options-theme-pill"
                    className="m3-segmented-pill"
                    transition={M3_SPRING_EXPRESSIVE}
                  />
                )}
                {opt.icon}
                <span>{opt.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="m3-card">
          <div className={layout.cardTitle}>取色来源</div>
          <div className={layout.cardSub}>
            选择固定使用你喜欢的种子色，或者让悬浮卡片和下划线自动融入每个网页自身的配色
          </div>
          <div
            className="m3-segmented"
            style={{ gridTemplateColumns: 'repeat(2, 1fr)', marginBottom: 16 }}
          >
            {(
              [
                { id: 'seed', label: '自定义主题色' },
                { id: 'page', label: '跟随网页自动取色' },
              ] as Array<{ id: ColorSource; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="m3-segmented-btn"
                data-active={settings.colorSource === opt.id}
                onClick={() => onPatchSettings({ colorSource: opt.id })}
              >
                {settings.colorSource === opt.id && (
                  <motion.span
                    layoutId="options-source-pill"
                    className="m3-segmented-pill"
                    transition={M3_SPRING_EXPRESSIVE}
                  />
                )}
                <span>{opt.label}</span>
              </button>
            ))}
          </div>

          <div className={panels.colorPickerRow}>
            <div className="m3-swatches">
              {SEED_PRESETS.map((preset) => (
                <motion.button
                  key={preset.hex}
                  type="button"
                  title={preset.name}
                  className="m3-swatch"
                  data-selected={settings.seedColor.toLowerCase() === preset.hex.toLowerCase()}
                  style={{ backgroundColor: preset.hex }}
                  whileHover={{ scale: 1.12 }}
                  whileTap={{ scale: 0.92 }}
                  transition={M3_SPRING_EXPRESSIVE}
                  onClick={() =>
                    onPatchSettings({
                      seedColor: preset.hex,
                      colorSource: 'seed',
                    })
                  }
                />
              ))}
            </div>

            <label className={panels.colorInputPill}>
              <input
                type="color"
                value={settings.seedColor}
                onChange={(e) =>
                  onPatchSettings({
                    seedColor: e.target.value,
                    colorSource: 'seed',
                  })
                }
              />
              <span>自选颜色 {settings.seedColor.toUpperCase()}</span>
            </label>
          </div>
        </div>

        <div className="m3-card">
          <div className={layout.cardTitle}>下划线淡雅程度</div>
          <div className={layout.cardSub}>
            实线为目标单词，虚线为固定短语，调节透明度避免干扰阅读
          </div>
          <div className={controls.sliderRow}>
            <input
              type="range"
              className={controls.slider}
              min={0.2}
              max={0.8}
              step={0.02}
              value={settings.underlineOpacity}
              onChange={(e) =>
                onPatchSettings({
                  underlineOpacity: Number(e.target.value),
                })
              }
            />
            <span>{Math.round(settings.underlineOpacity * 100)}%</span>
          </div>

          <div className={panels.previewBox}>
            The Linux{' '}
            <span
              style={{
                textDecorationLine: 'underline',
                textDecorationStyle: 'solid',
                textDecorationThickness: '1.5px',
                textUnderlineOffset: '3px',
                textDecorationColor: hexToRgba(primaryHex, settings.underlineOpacity),
              }}
            >
              kernel
            </span>{' '}
            should not{' '}
            <span
              style={{
                textDecorationLine: 'underline',
                textDecorationStyle: 'dashed',
                textDecorationThickness: '1.5px',
                textUnderlineOffset: '3px',
                textDecorationColor: hexToRgba(primaryHex, settings.underlineOpacity),
              }}
            >
              take memory allocation for granted
            </span>{' '}
            when handling network{' '}
            <span
              style={{
                textDecorationLine: 'underline',
                textDecorationStyle: 'solid',
                textDecorationThickness: '1.5px',
                textUnderlineOffset: '3px',
                textDecorationColor: hexToRgba(primaryHex, settings.underlineOpacity),
              }}
            >
              protocol
            </span>{' '}
            stacks.
          </div>
        </div>

        <div className="m3-card">
          <div className={layout.cardTitle}>词卡触发方式</div>
          <div className={layout.cardSub}>
            选择如何唤出单词卡片，改为快捷键或点击可彻底避免平时晃动鼠标误触
          </div>
          <div
            className="m3-segmented"
            style={{ gridTemplateColumns: 'repeat(4, 1fr)', marginBottom: 0 }}
          >
            {(
              [
                { id: 'hover', label: '鼠标悬停' },
                { id: 'alt-hover', label: 'Alt + 悬停' },
                { id: 'ctrl-hover', label: 'Ctrl + 悬停' },
                { id: 'click', label: '点击单词' },
              ] as Array<{ id: CardTriggerMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="m3-segmented-btn"
                data-active={settings.cardTrigger === opt.id}
                onClick={() => onPatchSettings({ cardTrigger: opt.id })}
              >
                {settings.cardTrigger === opt.id && (
                  <motion.span
                    layoutId="options-card-trigger-pill"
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
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
              marginBottom: settings.quickSearchEnabled ? 16 : 0,
            }}
          >
            <div>
              <div className={layout.cardTitle}>快捷查词面板</div>
              <div className={layout.cardSub} style={{ marginBottom: 0 }}>
                在任意网页按快捷键唤出搜索框，实时查英文单词、短语或用中文反查
              </div>
            </div>
            <M3Switch
              checked={settings.quickSearchEnabled}
              onChange={(quickSearchEnabled) => onPatchSettings({ quickSearchEnabled })}
              ariaLabel="快捷查词面板开关"
            />
          </div>
          {settings.quickSearchEnabled && (
            <div
              className="m3-segmented"
              style={{ gridTemplateColumns: 'repeat(4, 1fr)', marginBottom: 0 }}
            >
              {(
                [
                  { id: 'ctrl-space', label: 'Ctrl + 空格' },
                  { id: 'alt-space', label: 'Alt + 空格' },
                  { id: 'ctrl-shift-k', label: 'Ctrl + Shift + K' },
                  { id: 'alt-q', label: 'Alt + Q' },
                ] as Array<{ id: QuickSearchShortcut; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className="m3-segmented-btn"
                  data-active={settings.quickSearchShortcut === opt.id}
                  onClick={() => onPatchSettings({ quickSearchShortcut: opt.id })}
                >
                  {settings.quickSearchShortcut === opt.id && (
                    <motion.span
                      layoutId="options-quick-search-shortcut-pill"
                      className="m3-segmented-pill"
                      transition={M3_SPRING_EXPRESSIVE}
                    />
                  )}
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="m3-card">
          <div className={layout.cardTitle}>词卡出场动效</div>
          <div className={layout.cardSub}>
            选择词卡弹出和收起时的过渡风格，不喜欢动画可直接选瞬间直出
          </div>
          <div
            className="m3-segmented"
            style={{ gridTemplateColumns: 'repeat(4, 1fr)', marginBottom: 0 }}
          >
            {(
              [
                { id: 'fade', label: '柔和浮现' },
                { id: 'spring', label: '灵动弹跳' },
                { id: 'reveal', label: '顺势展开' },
                { id: 'none', label: '瞬间直出' },
              ] as Array<{ id: CardAnimationStyle; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                className="m3-segmented-btn"
                data-active={settings.cardAnimation === opt.id}
                onClick={() => onPatchSettings({ cardAnimation: opt.id })}
              >
                {settings.cardAnimation === opt.id && (
                  <motion.span
                    layoutId="options-card-animation-pill"
                    className="m3-segmented-pill"
                    transition={M3_SPRING_EXPRESSIVE}
                  />
                )}
                <span>{opt.label}</span>
              </button>
            ))}
          </div>
        </div>

        {settings.cardTrigger !== 'click' && (
          <div className="m3-card">
            <div className={layout.cardTitle}>词卡悬浮延迟</div>
            <div className={layout.cardSub}>
              设置光标停留在目标单词或短语上多久后弹出词卡，调高可减少划过时误触
            </div>
            <div className={controls.sliderRow}>
              <input
                type="range"
                className={controls.slider}
                min={0}
                max={1000}
                step={20}
                value={settings.hoverDelayMs}
                onChange={(e) =>
                  onPatchSettings({
                    hoverDelayMs: Number(e.target.value),
                  })
                }
              />
              <span style={{ minWidth: 58, textAlign: 'right' }}>
                {settings.hoverDelayMs === 0 ? '立即' : `${settings.hoverDelayMs} ms`}
              </span>
            </div>
            <div className={panels.presetRow} style={{ marginTop: 12, marginBottom: 0 }}>
              {[
                { label: '立即', ms: 0 },
                { label: '灵敏', ms: 120 },
                { label: '适中', ms: 300 },
                { label: '防误触', ms: 500 },
              ].map((preset) => (
                <motion.button
                  key={preset.ms}
                  type="button"
                  className={
                    settings.hoverDelayMs === preset.ms ? 'm3-btn-filled' : 'm3-btn-tonal'
                  }
                  whileTap={{ scale: 0.96 }}
                  transition={M3_SPRING_EXPRESSIVE}
                  onClick={() => onPatchSettings({ hoverDelayMs: preset.ms })}
                >
                  {preset.label} · {preset.ms}ms
                </motion.button>
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
