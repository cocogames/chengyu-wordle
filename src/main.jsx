import '@fontsource/nunito/400.css';
import '@fontsource/nunito/700.css';
import 'rc-switch/assets/index.css';

import './index.css';

import i18n from 'i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import { render } from 'preact';
import { initReactI18next } from 'react-i18next';

import en from '../i18n/en.json';
import zhCN from '../i18n/zh-CN.json';

import { App } from './app';

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      en: {
        translation: en,
      },
      zh: {
        translation: zhCN,
      },
    },
    fallbackLng: 'en',
    debug: /localhost/i.test(location.hostname),
    detection: {
      // localStorage is default
      lookupLocalStorage: 'locale',
      lookupCookie: 'locale',
    },
    interpolation: {
      escapeValue: false, // not needed for React
    },
  })
  .then(() => {
    const updateLocale = () => {
      const isChinese = i18n.resolvedLanguage === 'zh';
      const locale = isChinese ? 'zh-CN' : 'en';
      const title = i18n.t('app.metaTitle');
      const description = i18n.t('app.description');
      const imageAlt = i18n.t('app.imageAlt');
      const setMetaContent = (selector, content) => {
        document.querySelector(selector)?.setAttribute('content', content);
      };

      document.documentElement.lang = locale;
      document.title = title;
      setMetaContent('meta[name="description"]', description);
      setMetaContent('meta[property="og:title"]', title);
      setMetaContent('meta[property="og:description"]', description);
      setMetaContent('meta[property="og:site_name"]', i18n.t('app.siteName'));
      setMetaContent('meta[property="og:image:alt"]', imageAlt);
      setMetaContent(
        'meta[property="og:locale"]',
        isChinese ? 'zh_CN' : 'en_US',
      );
      setMetaContent('meta[name="twitter:title"]', title);
      setMetaContent('meta[name="twitter:description"]', description);
      setMetaContent('meta[name="twitter:image:alt"]', imageAlt);
      setMetaContent(
        'meta[name="apple-mobile-web-app-title"]',
        i18n.t('app.title'),
      );

      try {
        localStorage.setItem('locale', locale);
        const url = new URL(window.location.href);
        if (url.searchParams.has('lng')) {
          url.searchParams.set('lng', locale);
          window.history.replaceState(null, '', url);
        }
      } catch (e) {}

      const schemaElement = document.querySelector(
        'script[type="application/ld+json"]',
      );
      try {
        const schema = JSON.parse(schemaElement.textContent);
        const graph = schema['@graph'] || [];
        const gameSchema = graph.find((item) => item['@type'] === 'VideoGame');
        const faqSchema = graph.find((item) => item['@type'] === 'FAQPage');
        if (gameSchema) {
          gameSchema.name = i18n.t('app.title');
          gameSchema.description = description;
        }
        if (faqSchema) {
          faqSchema.inLanguage = locale;
          faqSchema.mainEntity = [1, 2, 3, 4].map((number) => ({
            '@type': 'Question',
            name: i18n.t(`faq.q${number}`),
            acceptedAnswer: {
              '@type': 'Answer',
              text: i18n.t(`faq.a${number}`),
            },
          }));
        }
        schemaElement.textContent = JSON.stringify(schema);
      } catch (e) {}
    };
    i18n.on('languageChanged', updateLocale);
    updateLocale();
  });

render(<App />, document.getElementById('app'));
