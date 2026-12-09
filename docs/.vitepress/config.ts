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
      { text: 'Executors', link: '/plugins/memory' },
      { text: 'API', link: '/api/typescript' },
    ],
    sidebar: [
      {
        text: 'Guide',
        items: [
          { text: 'Getting started', link: '/guide/getting-started' },
          { text: 'Search syntax', link: '/guide/syntax' },
          { text: 'Records', link: '/guide/records' },
          { text: 'Fields and operand kinds', link: '/guide/fields' },
          { text: 'Descriptions and translations', link: '/guide/translations' },
          { text: 'Extending', link: '/guide/extending' },
        ],
      },
      {
        text: 'Executors and plugins',
        items: [
          { text: 'In memory', link: '/plugins/memory' },
          { text: 'vue-grid', link: '/plugins/vue-grid' },
          { text: 'Search input (Vuetify)', link: '/plugins/vuetify' },
          { text: 'Databases', link: '/plugins/database' },
          { text: 'Django', link: '/plugins/django' },
          { text: 'adorm', link: '/plugins/adorm' },
          { text: 'fastapi-viewsets', link: '/plugins/fastapi-viewsets' },
        ],
      },
      {
        text: 'API reference',
        items: [
          { text: 'TypeScript', link: '/api/typescript' },
          { text: 'Python', link: '/api/python' },
        ],
      },
    ],
    socialLinks: [{ icon: 'github', link: 'https://github.com/dynamicforms/filtering' }],
    footer: { message: 'Released under the MIT License.', copyright: 'Copyright © 2026 Jure Erznožnik' },
  },
  ignoreDeadLinks: [/^http:\/\/localhost/],
});
