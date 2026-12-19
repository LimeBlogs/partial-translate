import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: '局部翻译',
    description: '网页局部高亮目标英语单词，悬浮显示当前语境最可能的词义，完整 Material You 设计与动效',
    homepage_url: 'https://github.com/LimeBlogs/partial-translate',
    permissions: ['storage', 'tabs', 'https://*/*', 'http://*/*'],
    browser_specific_settings: {
      gecko: {
        id: 'partial-translate@sudachi.top',
        strict_min_version: '115.0',
        data_collection_permissions: {
          required: ['none'],
        },
      },
    },
  },
});
