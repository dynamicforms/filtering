import { defineConfig } from 'vitepress';
import { crosslinksConfig } from 'vitepress-plugin-crosslinks';

export default defineConfig({
  title: 'DynamicForms Filtering',
  description:
    'Filter records for Python and TypeScript: a platform-agnostic JSON format, a text-to-filter parser, ' +
    'descriptions and executors for memory, Django ORM, adorm and fastapi-viewsets.',
  // Canonical URL of each page as published on docs.velis.si, under the `--base` given to the build.
  transformHead({ pageData, siteConfig }) {
    const path = pageData.relativePath.replace(/(^|\/)index\.md$/, '$1').replace(/\.md$/, '.html');
    return [['link', { rel: 'canonical', href: `https://docs.velis.si${siteConfig.site.base}${path}` }]];
  },
  markdown: {
    config: crosslinksConfig({
      projects: {
        adorm: 'https://docs.velis.si/adorm',
        fastapi_viewsets: 'https://docs.velis.si/dynamicforms/fastapi-viewsets',
        vue_i18n_python: 'https://docs.velis.si/vue-i18n-python',
      },
    }),
  },
  themeConfig: {
    nav: [
      { text: 'Home', link: '/' },
      { text: 'Guide', link: '/guide/getting-started' },
    ],
    sidebar: {
      '/guide/': [
        {
          text: 'Introduction',
          items: [{ text: 'Getting Started', link: '/guide/getting-started' }],
        },
      ],
    },
    socialLinks: [{ icon: 'github', link: 'https://github.com/dynamicforms/filtering' }],
    footer: { message: 'Released under the MIT License.', copyright: 'Copyright © 2026 Jure Erznožnik' },
  },
  ignoreDeadLinks: [/^http:\/\/localhost/],
});
