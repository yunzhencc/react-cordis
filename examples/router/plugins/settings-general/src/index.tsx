import type { Context } from '@deepseek-ai/cordis';
import type {} from '@examples/router-settings-layout';
import type {} from '@react-cordis/i18n';
import type {} from '@react-cordis/renderer';
import type {} from '@react-cordis/slots';
import { Slot } from '@react-cordis/renderer';
import { Settings } from 'lucide-react';
import styles from './index.module.css';

const messages = {
  zh: {
    general: { title: '常规' },
  },
  en: {
    general: { title: 'General' },
  },
} as const;

export const inject = ['i18n', 'settings', 'slots'];

const childSlots = {
  'settings.general.items': { kind: 'list', scope: 'root' },
} as const;

type GeneralSlots = typeof childSlots;

declare module '@react-cordis/slots' {
  interface SlotContracts extends GeneralSlots {}
}

export function apply(ctx: Context) {
  ctx.effect(() => ctx.i18n.register('settings-general', messages));
  ctx.settings.register({
    id: 'general',
    group: {
      id: 'personal',
      label: 'Personal',
      labelKey: 'settings-layout:settings.groups.personal',
      order: 100,
    },
    label: 'General',
    labelKey: 'settings-general:general.title',
    Icon: Settings,
    order: 0,
    Component: GeneralSettings,
    children: childSlots,
  });
}

function GeneralSettings() {
  return <div className={styles.content} data-settings-general><Slot name="settings.general.items" /></div>;
}
