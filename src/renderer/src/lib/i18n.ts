import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { en } from '../locales/en'
import { th } from '../locales/th'

void i18n.use(initReactI18next).init({
  resources: { th: { translation: th }, en: { translation: en } },
  lng: 'th',
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
  returnObjects: true
})

export default i18n
