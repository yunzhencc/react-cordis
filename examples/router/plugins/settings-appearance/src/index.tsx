import type { Context } from '@deepseek-ai/cordis';
import type {} from '@examples/router-settings-layout';
import type {} from '@react-cordis/theme';
import { Palette } from 'lucide-react';
import { AppearanceSettings } from './appearance-settings';
import { appearanceMessages } from './locales';

export const inject = ['i18n', 'settings', 'theme'];

export function apply(ctx: Context) {
  ctx.effect(() => ctx.i18n.register('settings-appearance', appearanceMessages));
  const theme = ctx.theme;
  ctx.settings.register({
    id: 'appearance',
    group: {
      id: 'personal',
      label: 'Personal',
      labelKey: 'settings-layout:settings.groups.personal',
      order: 100,
    },
    label: 'Appearance',
    labelKey: 'settings-appearance:appearance.title',
    Icon: Palette,
    order: 100,
    Component: () => <AppearanceSettings theme={theme} />,
  });
}
