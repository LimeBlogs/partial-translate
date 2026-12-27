<div align="center">
  <img src="./public/icon/128.png" width="96" alt="Logo" />
  <h1>局部翻译</h1>
  <p>在网页上标注或高亮你不认识的单词，辅佐你的英文翻译。</p>
  <p><sub>Highlight target English words on web pages and display the meaning.</sub></p>
  <p align="center">
  <a href="https://www.typescriptlang.org/" target="_blank" rel="noopener noreferrer" style="text-decoration:none;"><img src="https://img.shields.io/badge/TypeScript-1F2328?style=flat&logo=typescript&logoColor=3178C6" alt="TypeScript" /></a>
  <a href="https://react.dev/" target="_blank" rel="noopener noreferrer" style="text-decoration:none;"><img src="https://img.shields.io/badge/React-1F2328?style=flat&logo=react&logoColor=61DAFB" alt="React" /></a>
  <a href="https://wxt.dev/" target="_blank" rel="noopener noreferrer" style="text-decoration:none;"><img src="https://img.shields.io/badge/WXT-1F2328?style=flat&logo=wxt&logoColor=4FA048" alt="WXT" /></a>
  <a href="https://vite.dev/" target="_blank" rel="noopener noreferrer" style="text-decoration:none;"><img src="https://img.shields.io/badge/Vite-1F2328?style=flat&logo=vite&logoColor=646CFF" alt="Vite" /></a>
  <p>
    <a href="https://addons.mozilla.org/zh-CN/firefox/addon/partial-translate/"><img src="./assets/devin_firefox_badge.svg" height="54" alt="Firefox" /></a>
    &emsp;
    <a href="https://microsoftedge.microsoft.com/addons/detail/%E5%B1%80%E9%83%A8%E7%BF%BB%E8%AF%91/fdigebaeilhblgolfcefcgkcgnabhcde"><img src="./assets/devin_edge_badge.svg" height="54" alt="Edge" /></a>
  </p>
</div>

<hr>

<div align="center">
  <h2>功能概览</h2>
  <p>自行安装后查看，你会明白一切。</p>
    <table>
    <tr>
        <td width="33%" align="center"><img src="https://github.com/user-attachments/assets/0776a83c-6878-425e-911b-19ae7716d1b0" alt="场景1" /></td>
        <td width="33%" align="center"><img src="https://github.com/user-attachments/assets/29dd44bb-70a1-4f84-b5c1-b36eac5c0abf" alt="场景2" /></td>
     <td width="33%" align="center"><img src="https://github.com/user-attachments/assets/2dd0ec4e-397e-41d9-a1b0-121e6f2fb53c" alt="场景3" /></td>
    </tr>
    <tr>
        <td align="center"><b>释义词卡</b><br/>悬浮展示单词释义、词性、以及派生等属性。</td>
        <td align="center"><b>悬浮标注</b><br/>单词上直接悬浮展示其释义以及词性。</td>
        <td align="center"><b>快速搜索</b><br/>按下Ctrl+Space，开始快速搜索单词。</td>
    </tr>
    </table>
</div>

> [!NOTE]
> 本插件绝大多数数据均保存在本地，不会收集浏览历史或上传用户数据。如若你使用了插件的“大爆炸”网络释义，你的查找的单词可能会发送给`cn.bing.com`。

---

## 词典

局部翻译并非100%准确，因此，你可以使用自定义词表来提高翻译的准确性。
<br>稍微整理了几个词典，在本仓库的[**glossaries**](https://github.com/LimeBlogs/partial-translate/tree/main/glossaries)目录下。
<br>你可以在插件的`自定义词表-添加词表-远程词表`并填入远程URL或者本地开一个来拓展你的词表。
| 名称 |  订阅 |
| :--- | :--- |
| **X** | [x-com.json](https://raw.githubusercontent.com/LimeBlogs/partial-translate/refs/heads/main/glossaries/x-com.json) |
| **GitHub** | [github.json](https://raw.githubusercontent.com/LimeBlogs/partial-translate/refs/heads/main/glossaries/github.json) |
| **专有名词** | [ai-proper-nouns.json](https://raw.githubusercontent.com/LimeBlogs/partial-translate/refs/heads/main/glossaries/ai-proper-nouns.json) |
| **AI 术语** |  [ai-glossary.json](https://raw.githubusercontent.com/LimeBlogs/partial-translate/refs/heads/main/glossaries/ai-glossary.json) |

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
然后在`.output`目录下获取产物。

## 致谢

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