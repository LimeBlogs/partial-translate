import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import controls from '../entrypoints/options/styles/controls.module.css';
import layout from '../entrypoints/options/styles/layout.module.css';
import type {
  FetchLlmModelsResponse,
  LlmCacheStatsResponse,
  TestLlmConnectionResponse,
} from '../lib/messages';
import { M3_SPRING_EXPRESSIVE } from '../lib/motion';
import type { LlmConfig, LlmModelInfo } from '../lib/types';
import { CheckCircleIcon, DeleteIcon, RefreshIcon, SearchIcon } from './Icons';
import { M3LoadingIndicator } from './M3LoadingIndicator';
import styles from './LlmSettingsPanel.module.css';

interface LlmSettingsPanelProps {
  config: LlmConfig;
  onChange: (patch: Partial<LlmConfig>) => void;
}

export function LlmSettingsPanel({ config, onChange }: LlmSettingsPanelProps) {
  const [showKey, setShowKey] = useState(false);
  const [models, setModels] = useState<LlmModelInfo[]>([]);
  const [modelSearch, setModelSearch] = useState('');
  const [fetchingModels, setFetchingModels] = useState(false);
  const [testing, setTesting] = useState(false);
  const [cacheStats, setCacheStats] = useState<{ count: number; max: number }>({
    count: 0,
    max: 10000,
  });
  const [clearingCache, setClearingCache] = useState(false);
  const [notice, setNotice] = useState<{
    kind: 'ok' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    void browser.runtime
      .sendMessage({ type: 'LLM_CACHE_GET_STATS' })
      .then((raw) => {
        const res = raw as LlmCacheStatsResponse | undefined;
        if (res && typeof res.count === 'number') {
          setCacheStats(res);
        }
      })
      .catch(() => { });
  }, []);

  async function handleClearCache() {
    setClearingCache(true);
    try {
      await browser.runtime.sendMessage({ type: 'LLM_CACHE_CLEAR' });
      setCacheStats((prev) => ({ ...prev, count: 0 }));
      setNotice({ kind: 'ok', text: '已清空本地翻译缓存' });
    } catch {
      setNotice({ kind: 'error', text: '清空缓存失败' });
    } finally {
      setClearingCache(false);
    }
  }

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return models;
    return models.filter(
      (m) => m.id.toLowerCase().includes(q) || (m.ownedBy?.toLowerCase().includes(q) ?? false),
    );
  }, [models, modelSearch]);

  async function handleFetchModels() {
    setFetchingModels(true);
    setNotice(null);
    try {
      const res = (await browser.runtime.sendMessage({
        type: 'FETCH_LLM_MODELS',
        baseUrl: config.baseUrl,
        apiKey: config.apiKey,
      })) as FetchLlmModelsResponse | undefined;
      if (res?.ok) {
        setModels(res.models);
        setModelSearch('');
        if (!config.model.trim() && res.models[0]) {
          onChange({ model: res.models[0].id });
        }
        setNotice({
          kind: 'ok',
          text: `已拉取 ${res.models.length} 个可用模型`,
        });
      } else {
        setNotice({
          kind: 'error',
          text: res?.error ?? '拉取模型列表失败',
        });
      }
    } catch {
      setNotice({
        kind: 'error',
        text: '拉取模型列表失败，请检查网络连接',
      });
    } finally {
      setFetchingModels(false);
    }
  }

  async function handleTestConnection() {
    setTesting(true);
    setNotice(null);
    try {
      const res = (await browser.runtime.sendMessage({
        type: 'TEST_LLM_CONNECTION',
        baseUrl: config.baseUrl,
        apiKey: config.apiKey,
        model: config.model,
      })) as TestLlmConnectionResponse | undefined;
      if (res?.ok) {
        const ms = typeof res.latencyMs === 'number' ? `，耗时 ${res.latencyMs}ms` : '';
        setNotice({
          kind: 'ok',
          text: `连接成功${ms}`,
        });
      } else {
        setNotice({
          kind: 'error',
          text: res?.error ?? '连接测试失败',
        });
      }
    } catch {
      setNotice({
        kind: 'error',
        text: '连接测试失败，请检查接口地址或网络',
      });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div>
      <h1 className={layout.heading}>大模型翻译</h1>
      <p className={layout.desc}>
        配置 OpenAI 兼容接口后，可手动触发整页逐句悬浮翻译，过短的界面元素继续沿用本地词典。
      </p>

      <div className={layout.stack}>
        <div className="m3-card">
          <div className={layout.cardTitle}>接口与模型</div>
          <div className={layout.cardSub}>
            支持 OpenAI 兼容格式。
          </div>

          <div className={styles.stackFields}>
            <div className={styles.fieldGroup}>
              <div className={styles.fieldLabelRow}>
                <span className={styles.fieldLabel}>接口地址</span>
                <span className={styles.fieldHint}>通常以 /v1 结尾</span>
              </div>
              <input
                type="url"
                className={controls.input}
                placeholder="https://api.openai.com/v1"
                value={config.baseUrl}
                onChange={(e) => onChange({ baseUrl: e.target.value })}
              />
            </div>

            <div className={styles.fieldGroup}>
              <div className={styles.fieldLabelRow}>
                <span className={styles.fieldLabel}>API Key</span>
                <span className={styles.fieldHint}>仅保存在本地浏览器，不会上传</span>
              </div>
              <div className={controls.inputRow}>
                <input
                  type={showKey ? 'text' : 'password'}
                  className={controls.input}
                  placeholder="sk-..."
                  value={config.apiKey}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(e) => onChange({ apiKey: e.target.value })}
                />
                <button
                  type="button"
                  className={styles.toggleKeyBtn}
                  onClick={() => setShowKey((v) => !v)}
                >
                  {showKey ? '隐藏' : '显示'}
                </button>
              </div>
            </div>

            <div className={styles.fieldGroup}>
              <div className={styles.fieldLabelRow}>
                <span className={styles.fieldLabel}>模型名称</span>
                <span className={styles.fieldHint}>可从下方拉取后点选，也可直接输入</span>
              </div>
              <input
                type="text"
                className={controls.input}
                placeholder="例如 gpt-4o-mini、deepseek-chat"
                value={config.model}
                spellCheck={false}
                onChange={(e) => onChange({ model: e.target.value })}
              />
            </div>

            <div className={styles.actionRow}>
              <motion.button
                type="button"
                className="m3-btn-tonal"
                disabled={fetchingModels || testing}
                whileTap={{ scale: 0.96 }}
                transition={M3_SPRING_EXPRESSIVE}
                onClick={() => void handleFetchModels()}
              >
                <RefreshIcon size={16} />
                <span>{fetchingModels ? '拉取中...' : '拉取远程模型列表'}</span>
              </motion.button>
              <motion.button
                type="button"
                className="m3-btn-filled"
                disabled={testing || fetchingModels}
                whileTap={{ scale: 0.96 }}
                transition={M3_SPRING_EXPRESSIVE}
                onClick={() => void handleTestConnection()}
              >
                <CheckCircleIcon size={16} />
                <span>{testing ? '测试中...' : '测试连接'}</span>
              </motion.button>
            </div>

            <AnimatePresence initial={false}>
              {(fetchingModels || testing) && (
                <motion.div
                  key="llm-loading"
                  className={`${styles.statusBar} ${styles.loaderWrap}`}
                  initial={{ opacity: 0, y: -6, scale: 0.985 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.985 }}
                  transition={M3_SPRING_EXPRESSIVE}
                >
                  <M3LoadingIndicator size={26} />
                  <span>{fetchingModels ? '正在从远程接口获取模型列表...' : '正在测试模型连通性...'}</span>
                </motion.div>
              )}

              {!fetchingModels && !testing && notice && (
                <motion.div
                  key="llm-notice"
                  className={`${styles.statusBar} ${notice.kind === 'ok' ? styles.statusOk : styles.statusError
                    }`}
                  initial={{ opacity: 0, y: -6, scale: 0.985 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.985 }}
                  transition={M3_SPRING_EXPRESSIVE}
                >
                  <span>{notice.text}</span>
                </motion.div>
              )}
            </AnimatePresence>

            <AnimatePresence initial={false}>
              {models.length > 0 && (
                <motion.div
                  key="llm-model-picker"
                  className={styles.modelPickerBox}
                  initial={{ opacity: 0, y: -8, scale: 0.985 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, scale: 0.985 }}
                  transition={M3_SPRING_EXPRESSIVE}
                >
                  <div className={styles.modelPickerHead}>
                    <div className={controls.searchWrap}>
                      <SearchIcon size={16} />
                      <input
                        type="text"
                        className={controls.input}
                        placeholder="搜索模型名称..."
                        value={modelSearch}
                        onChange={(e) => setModelSearch(e.target.value)}
                      />
                    </div>
                    <span className={styles.modelCount}>
                      {filteredModels.length} / {models.length}
                    </span>
                  </div>

                  <div className={styles.modelList}>
                    {filteredModels.length === 0 ? (
                      <div className={controls.emptyState}>没有匹配的模型</div>
                    ) : (
                      filteredModels.map((item) => {
                        const selected = config.model.trim() === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            className={styles.modelOption}
                            data-selected={selected}
                            onClick={() => onChange({ model: item.id })}
                          >
                            <span>{item.id}</span>
                            {item.ownedBy && (
                              <span className={styles.modelOwner}>{item.ownedBy}</span>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        <div className="m3-card">
          <div className={styles.fieldLabelRow} style={{ marginBottom: 4 }}>
            <div className={layout.cardTitle} style={{ marginBottom: 0 }}>
              自定义提示词
            </div>
            <span className={styles.fieldHint}>{config.systemPrompt.length} 字</span>
          </div>
          <div className={layout.cardSub}>
            可自定义，后续工具调用循环会直接把它作为指令发给模型。
          </div>
          <textarea
            className={styles.promptArea}
            placeholder="在这里输入你的 System Prompt..."
            value={config.systemPrompt}
            onChange={(e) => onChange({ systemPrompt: e.target.value })}
          />
        </div>

        <div className="m3-card">
          <div className={layout.cardTitle}>运行参数</div>
          <div className={layout.cardSub}>
            控制每批送给模型的句子数量、工具循环上限和输出随机度。
          </div>

          <div className={styles.paramList}>
            <div className={styles.paramItem}>
              <div className={styles.paramTop}>
                <span className={styles.fieldLabel}>每批发送句数</span>
                <span className={styles.paramValue}>{config.batchSize} 句</span>
              </div>
              <div className={controls.sliderRow}>
                <input
                  type="range"
                  className={controls.slider}
                  min={4}
                  max={100}
                  step={1}
                  value={config.batchSize}
                  onChange={(e) => onChange({ batchSize: Number(e.target.value) })}
                />
              </div>
            </div>

            <div className={styles.paramItem}>
              <div className={styles.paramTop}>
                <span className={styles.fieldLabel}>单批最大工具循环步数</span>
                <span className={styles.paramValue}>{config.maxTurns} 步</span>
              </div>
              <div className={controls.sliderRow}>
                <input
                  type="range"
                  className={controls.slider}
                  min={2}
                  max={20}
                  step={1}
                  value={config.maxTurns}
                  onChange={(e) => onChange({ maxTurns: Number(e.target.value) })}
                />
              </div>
            </div>

            <div className={styles.paramItem}>
              <div className={styles.paramTop}>
                <span className={styles.fieldLabel}>输出温度</span>
                <span className={styles.paramValue}>{config.temperature.toFixed(1)}</span>
              </div>
              <div className={controls.sliderRow}>
                <input
                  type="range"
                  className={controls.slider}
                  min={0}
                  max={1}
                  step={0.1}
                  value={config.temperature}
                  onChange={(e) => onChange({ temperature: Number(e.target.value) })}
                />
              </div>
            </div>

            <div className={styles.paramItem}>
              <div className={styles.paramTop}>
                <span className={styles.fieldLabel}>跨批参考上下文句数</span>
                <span className={styles.paramValue}>
                  {config.contextCount === 0 ? '关闭' : `${config.contextCount} 句`}
                </span>
              </div>
              <div className={controls.sliderRow}>
                <input
                  type="range"
                  className={controls.slider}
                  min={0}
                  max={20}
                  step={1}
                  value={config.contextCount}
                  onChange={(e) => onChange({ contextCount: Number(e.target.value) })}
                />
              </div>
            </div>

            <div className={styles.fieldGroup}>
              <div className={styles.fieldLabelRow}>
                <span className={styles.fieldLabel}>最大回复长度</span>
                <span className={styles.fieldHint}>留空或填 0 表示跟随模型默认</span>
              </div>
              <input
                type="number"
                className={controls.input}
                min={0}
                max={131072}
                step={256}
                placeholder="0 表示默认，例如 4096 或 8192"
                value={config.maxTokens === 0 ? '' : config.maxTokens}
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  if (!raw) {
                    onChange({ maxTokens: 0 });
                    return;
                  }
                  const num = Number(raw);
                  if (Number.isFinite(num)) {
                    onChange({ maxTokens: Math.max(0, Math.min(131072, Math.round(num))) });
                  }
                }}
              />
            </div>
          </div>
        </div>

        <div className="m3-card">
          <div className={styles.cacheRow}>
            <div>
              <div className={layout.cardTitle} style={{ marginBottom: 4 }}>
                本地翻译缓存
              </div>
              <div className={layout.cardSub} style={{ marginBottom: 0 }}>
                按完整域名、模型和原句缓存译文，已存 {cacheStats.count.toLocaleString()} /{' '}
                {cacheStats.max.toLocaleString()} 句，满了自动淘汰最久未用记录。
              </div>
            </div>
            <motion.button
              type="button"
              className="m3-btn-tonal"
              disabled={clearingCache || cacheStats.count === 0}
              whileTap={{ scale: 0.96 }}
              transition={M3_SPRING_EXPRESSIVE}
              onClick={() => void handleClearCache()}
            >
              <DeleteIcon size={16} />
              <span>{clearingCache ? '清空中...' : '清空缓存'}</span>
            </motion.button>
          </div>
        </div>
      </div>
    </div>
  );
}
