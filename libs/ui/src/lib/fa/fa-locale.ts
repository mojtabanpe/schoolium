import { LOCALE_ID, type Provider } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeFa from '@angular/common/locales/fa';
import localeFaExtra from '@angular/common/locales/extra/fa';

/**
 * Sets the Angular display locale to `fa-IR` so built-in Date/Number/Currency pipes and
 * internationalization render Persian digits, separators and the Iranian calendar where
 * applicable. Register once per application in its providers.
 */
export function provideFaLocale(): Provider[] {
  registerLocaleData(localeFa, 'fa-IR', localeFaExtra);
  return [{ provide: LOCALE_ID, useValue: 'fa-IR' }];
}
