# 隐私政策 / Privacy Policy

GitHub 仓库 / Repository: [https://github.com/LimeBlogs/partial-translate](https://github.com/LimeBlogs/partial-translate)

---

## 中文

本扩展「局部翻译」非常重视您的隐私。所有离线词典、生词高亮与快捷查词等核心功能均在您的本地浏览器中离线运行；联网功能均为可选，仅在您主动配置或手动触发时才会向对应目标发起请求。

### 1. 我们不收集任何个人数据
本扩展不包含任何统计分析、广告追踪或遥测代码，开发者不运营任何后端服务器，不会收集、存储、上传或出售您的个人身份信息、浏览历史、API 密钥或网页内容。

### 2. 核心功能本地离线处理
扩展会在您访问的网页中本地读取页面文本与样式，仅用于识别英文单词与短语、本地词性标注、领域判断、快捷查词与网页动态取色。在您未手动触发可选联网功能的情况下，网页内容不会发送到任何外部服务器。

### 3. 本地数据存储
以下数据仅保存在您浏览器的本地存储中，用于维持使用体验，不会上传给扩展开发者：
- 扩展偏好设置、网站黑名单以及标记为「已认识」的单词和短语；
- 您导入或创建的自定义词表以及远程订阅词表的本地副本；
- 您自行填写的大模型接口地址、API Key、模型名称与提示词配置；
- 本地大模型翻译缓存（按域名、模型与原句摘要存储，上限 10,000 句，用于在重复浏览时直接命中以节省额度；可在设置页随时一键清空，且不会包含在配置导出备份文件中）。

### 4. 可选的必应网络释义
仅在您手动开启「必应网络释义」开关，并且在大爆炸划词卡片中主动下滑加载或查询离线词库未收录的生词时，才会将当前查询的单个英文单词发送至必应词典 `cn.bing.com` 以获取网络释义。该请求不包含您的浏览记录或网页全文，您可随时在设置中关闭。

### 5. 可选的远程词表订阅
仅在您于设置页主动填入远程词表 URL 进行元信息预读或手动拉取同步时，扩展才会直接向您指定的 URL 发起只读请求，用于读取词表名称、生效域名与词条内容。

### 6. 可选的大模型翻译（用户自配接口）
本扩展不内置、不代理也不托管任何大模型服务。仅在您自行配置 OpenAI 兼容接口与模型，并主动执行以下操作时，扩展才会直接向您填写的接口地址发起请求：
- 在设置页点击「拉取模型列表」或「测试连通性」；
- 在扩展弹窗中主动点击整页翻译、继续翻译或强制重翻（发送当前网页标题、域名、主题领域、待翻译的英文句子以及必要的段落上下文与最近数句参考译文）；
- 在大爆炸划词卡片中主动切换到「翻译」标签（发送当前选中的英文文本、所在完整句、前后最多六句上下文以及页面标题、域名与主题领域）。

上述请求均由您的浏览器直接发往您自行选择的模型服务商，不经过扩展开发者。相关数据的处理方式请以您所选服务商的隐私政策为准。

### 7. 政策更新
如果后续版本的功能变动涉及数据处理方式调整，本隐私政策将同步更新。如有疑问或反馈，欢迎前往 [GitHub 仓库](https://github.com/LimeBlogs/partial-translate) 提交 Issue。

---

## English

Partial Translation values your privacy. All core features—including offline dictionary lookups, vocabulary highlighting, local part-of-speech tagging, and quick search—run entirely offline inside your browser. All network features are optional and only run when you explicitly configure or trigger them.

### 1. No Personal Data Collection
This extension contains no analytics, advertising, tracking, or telemetry code. The developer operates no backend servers and does not collect, store, transmit, or sell your personal information, browsing history, API keys, or webpage content.

### 2. Local Processing for Core Features
The extension reads text and styles on webpages you visit locally in memory solely to identify English words and phrases, run local part-of-speech tagging, detect topic domains, power quick search, and extract page accent colors. Unless you manually trigger an optional online feature, no webpage content is sent to any external server.

### 3. Local Data Storage
The following data is stored solely in your browser's local storage and is never uploaded to the extension developer:
- Extension preferences, site blacklist, and words or phrases marked as known;
- Custom local glossaries and local copies of subscribed remote glossaries;
- Your self-configured LLM API endpoint, API key, model name, and prompt settings;
- Local LLM translation cache (indexed by hostname, model, and sentence hash, up to 10,000 entries, used to avoid redundant API calls; can be cleared anytime in settings and is excluded from exported backup files).

### 4. Optional Bing Web Definitions
Only when you enable Bing Web Definitions and actively scroll to load web definitions or query an unlisted word in the Big Bang card will that single English word be sent to Bing Dictionary at `cn.bing.com`. No browsing history or full page content is included, and you can disable this feature anytime in settings.

### 5. Optional Remote Glossary Subscriptions
Only when you enter a remote glossary URL in settings to preview metadata or manually sync entries will the extension send a direct read-only request to the URL you provided to fetch the glossary name, target domains, and entries.

### 6. Optional LLM Translation (User-Configured Endpoint)
This extension does not bundle, proxy, or host any LLM service. Requests are sent directly to your configured OpenAI-compatible endpoint only when you configure it and explicitly trigger an action:
- Clicking "Fetch Models" or "Test Connection" in settings;
- Manually starting, resuming, or retranslating a full page from the popup (sends page title, hostname, topic label, English sentences to translate, surrounding paragraph context, and recent translated sentences for consistency);
- Manually switching to the "Translate" tab in the Big Bang selection card (sends the selected English text, its enclosing sentence, up to 6 surrounding context sentences, and page title, hostname, and topic label).

All LLM requests go directly from your browser to your chosen provider without passing through the developer. Please refer to your chosen LLM provider's privacy policy for how they handle API requests.

### 7. Policy Updates
If future updates change how data is handled, this Privacy Policy will be updated accordingly. For questions or feedback, please open an issue on our [GitHub repository](https://github.com/LimeBlogs/partial-translate).
