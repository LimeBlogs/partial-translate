import { defineConfig } from 'wxt';

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: ({ browser }) => {
    const isFirefox = browser === 'firefox';
    return {
      default_locale: 'zh_CN',
      name: '__MSG_extName__',
      description: '__MSG_extDescription__',
      homepage_url: 'https://github.com/LimeBlogs/partial-translate',
      permissions: isFirefox
        ? ['storage', 'tabs', 'https://*/*', 'http://*/*']
        : ['storage', 'tabs'],
      ...(isFirefox
        ? {
            browser_specific_settings: {
              gecko: {
                id: 'partial-translate@sudachi.top',
                strict_min_version: '115.0',
                data_collection_permissions: {
                  required: ['none'],
                },
              },
            },
          }
        : {
            host_permissions: ['https://*/*', 'http://*/*'],
          }),
    };
  },
});
