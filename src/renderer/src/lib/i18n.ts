import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { en } from '../locales/en'
import { th } from '../locales/th'

void i18n.use(initReactI18next).init({
  // English is the main language; Thai falls back to it for anything not translated.
  resources: { en: { translation: en }, th: { translation: th } },
  lng: 'en',
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
  returnObjects: true
})

export default i18n
