<div align="center">
  <img src="./public/icon/128.png" width="96" alt="Logo" />
  <h1>局部翻译</h1>
  <p>在网页上标注或高亮你不认识的单词，辅佐你的英文翻译。</p>
  <p><sub>Highlight target English words on web pages and display the meaning.</sub></p>
  <p align="center">
  <img src="https://img.shields.io/badge/TypeScript-1F2328?style=flat&logo=typescript&logoColor=3178C6" alt="TypeScript" />
  <img src="https://img.shields.io/badge/React-1F2328?style=flat&logo=react&logoColor=61DAFB" alt="React" />
  <img src="https://img.shields.io/badge/WXT-1F2328?style=flat&logo=wxt&logoColor=4FA048" alt="WXT" />
  <img src="https://img.shields.io/badge/Vite-1F2328?style=flat&logo=vite&logoColor=646CFF" alt="Vite" />
</p>
  <p>
    <a href="https://addons.mozilla.org/zh-CN/firefox/addon/partial-translate/"><img src="./assets/devin_firefox_badge.svg" height="54" alt="Firefox" /></a>
    &emsp;
    <a href="https://microsoftedge.microsoft.com/addons/detail/%E5%B1%80%E9%83%A8%E7%BF%BB%E8%AF%91/fdigebaeilhblgolfcefcgkcgnabhcde"><img src="./assets/devin_edge_badge.svg" height="54" alt="Edge" /></a>
  </p>
  
</div>

<hr>

<div align="center">
  <h2>功能概览</h2>
  <p>以下功能的快捷键、使用习惯、个性化，均可在插件面板设置。</p>
    <table>
    <tr>
        <td width="33%" align="center"><img src="https://github.com/user-attachments/assets/0776a83c-6878-425e-911b-19ae7716d1b0" alt="场景1" /></td>
        <td width="33%" align="center"><img src="https://github.com/user-attachments/assets/29dd44bb-70a1-4f84-b5c1-b36eac5c0abf" alt="场景2" /></td>
     <td width="33%" align="center"><img src="https://github.com/user-attachments/assets/2dd0ec4e-397e-41d9-a1b0-121e6f2fb53c" alt="场景3" /></td>
    </tr>
    <tr>
        <td align="center"><b>释义词卡</b><br/>鼠标悬浮展示单词释义、词性、以及派生等属性。</td>
        <td align="center"><b>悬浮标注</b><br/>在单词上直接悬浮展示其释义以及词性。</td>
        <td align="center"><b>快速搜索</b><br/>按下Ctrl+Space，开始快速搜索单词。</td>
    </tr>
    </table>
</div>


<div align="center">
  <h2>快速开始</h2>
  <p><b>对于 Firefox</b>：直接通过本README顶部所给出的徽标，进入<a href="https://addons.mozilla.org/zh-CN/firefox/addon/partial-translate/"> AMO </a>下载即可。</p>
  <p><b>对于 Edge/Chrome</b>：直接通过本README顶部所给出的徽标，进入<a href="https://microsoftedge.microsoft.com/addons/detail/%E5%B1%80%E9%83%A8%E7%BF%BB%E8%AF%91/fdigebaeilhblgolfcefcgkcgnabhcde"> Edge Addons </a>下载即可</p>
  <p><i>当然，你也可以直接在Firefox/Edge商店搜索“局部翻译（Partial Translate）”来获取本插件。安装完毕后，关闭浏览器窗口再次打开即可生效。</i></p>
  <hr> 
  <h3>个性化</h3>
  <p>推荐你在第一次安装该插件时，将其固定到<b>你的工具栏</b>以便随时根据你的使用喜好进行调整。</p>
  <p>更多设置具体参阅点击插件图标后弹出菜单底部的完整设置页面。</p>
</div>

> [!NOTE]
> **隐私声明**：本插件所有配置与数据均保存在本地浏览器存储中，不会收集浏览历史或上传任何用户数据。如若你使用了插件的“大爆炸”网络释义，你的查找的单词可能会发送给`cn.bing.com`。

---

## 特性
- 通过**wink-nlp**或**averaged_perceptron**，局部翻译可以基于部分上下文判断目标词在**当前句子**内的词性。
- 完整的**Material You Design**动效与莫奈取色支持（或许稍有不完善之处）。
- 支持导入/导出**第三方**词典，并且可以对不同词典设置**作用域**。
- 多的我有点懒得写，自己看设置好嘛awa。

## 词典
局部翻译并非100%准确，因此，你可以使用自定义词表来提高翻译的准确性。
<br>稍微整理了几百个词并制作成了词典，在本仓库的[**glossaries**](https://github.com/LimeBlogs/partial-translate/tree/main/glossaries)目录下。
<br>你可以在插件的`自定义词表-添加词表-远程词表`并填入远程URL或者本地开一个来拓展你的词表。
| 词表名称 | 适用场景 | 远程订阅链接 |
| :--- | :--- | :--- |
| **X 常见词** | X (Twitter) 日常浏览 | [x-com.json](https://raw.githubusercontent.com/LimeBlogs/partial-translate/refs/heads/main/glossaries/x-com.json) |
| **GitHub 常见词** | 开源仓库与 Issue 阅读 | [github.json](https://raw.githubusercontent.com/LimeBlogs/partial-translate/refs/heads/main/glossaries/github.json) |
| **互联网专有名词** | 科技资讯与社区黑话 | [ai-proper-nouns.json](https://raw.githubusercontent.com/LimeBlogs/partial-translate/refs/heads/main/glossaries/ai-proper-nouns.json) |
| **AI 术语** | 论文、模型与工程文档 | [ai-glossary.json](https://raw.githubusercontent.com/LimeBlogs/partial-translate/refs/heads/main/glossaries/ai-glossary.json) |

<hr> 

## 词性识别
该插件的词性识别得益于以下两个架构，这也是局部翻译和其他翻译插件区别最大的一点。没了这俩，我可以用最直白、最不饶弯子的话告诉你，它仍然是划词翻译领域界的大神。
<br>
<br>
**局部翻译**很大程度上超越了市面上很多臃肿的插件。

> [!NOTE]
> **Tip**：本插件使用**LLM**生成与维护，请各位男娘、Linux用户、Minecraft模组手写哥、Rust重构大神、鲸鱼娘爱好者、vibeCoding反对者、AISlop反对者等群体放过我，轻喷。让我稍微吹个牛逼谢谢你。

### wink-nlp
wink-nlp 是一个专为 JavaScript / Node.js 设计的轻量级、高性能自然语言处理（NLP）库。主要以英文为主，这是局部翻译一开始对于词性识别这一特性所准备的方案。
>值得注意的是，现在插件优先使用“平均感知器”模型进行日常任务，除非你在插件页面手动打开。
### Averaged Perceptron
该方案比上述方案牛逼多了，不过在开始前，你需要准备训练数据。局部翻译所使用的数据来自 [**UD_English-EWT**](https://github.com/UniversalDependencies/UD_English-EWT) 。
<br>接着，开始训练，然后对成品权重进行**枝剪**与**压缩**，对其适配即可进行使用。

<br>这他妈好像是废话。

<hr> 

## 构建
首先，安装依赖。
```bash
npm install
```
接着，对于 Chrome 插件打包，只需要使用
```
npm run zip
```
对于 Firefox 则是
```
npm run zip:firefox
```
然后你就可以在`.output`目录下获取产物。

## 致谢

感谢以下开源项目，局部翻译的核心功能骨架均来自开源社区。

- [ECDICT](https://github.com/skywind3000/ECDICT): 该插件的核心词典数据。
- [english-phrases](https://github.com/Akiyama-sama/english-phrases): 英语短语方面的补充数据。
- [UD_English-EWT](https://github.com/UniversalDependencies/UD_English-EWT): 平均感知器的训练语料，提供词性识别。
- [wink-nlp](https://github.com/winkjs/wink-nlp): 一开始该插件采用的词性识别方案。
- [material-color-utilities](https://github.com/material-foundation/material-color-utilities): 材料设计的配色算法

### 技术栈
- [wxt](https://github.com/wxt-dev/wxt): 插件开发框架
- [motion](https://github.com/motiondivision/motion): 插件的动画库
- [React](https://github.com/facebook/react) & [vite](https://github.com/vitejs/vite): 前端库和构建工具
- [TypeScript](https://github.com/microsoft/TypeScript): 核心语言