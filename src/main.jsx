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
  .then((t) => {
    const updateLocale = () => {
      const isChinese = i18n.resolvedLanguage === 'zh';
      const title = t('app.metaTitle');
      const description = t('app.description');
      const setMetaContent = (selector, content) => {
        document.querySelector(selector)?.setAttribute('content', content);
      };

      document.documentElement.lang = isChinese ? 'zh-CN' : 'en';
      document.title = title;
      setMetaContent('meta[name="description"]', description);
      setMetaContent('meta[property="og:title"]', title);
      setMetaContent('meta[property="og:description"]', description);
      setMetaContent(
        'meta[property="og:locale"]',
        isChinese ? 'zh_CN' : 'en_US',
      );
      setMetaContent('meta[name="twitter:title"]', title);
      setMetaContent('meta[name="twitter:description"]', description);
    };
    i18n.on('languageChanged', updateLocale);
    updateLocale();
  });

render(<App />, document.getElementById('app'));
