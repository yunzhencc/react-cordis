// @vitest-environment jsdom

import type { Context as CordisContext } from '@deepseek-ai/cordis';
import { Context } from '@deepseek-ai/cordis';
import * as appLayout from '@examples/router-app-layout';
import * as i18n from '@react-cordis/i18n';
import * as renderer from '@react-cordis/renderer';
import * as router from '@react-cordis/router';
import { act } from 'react';
import { NavLink } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as dashboard from './index';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

async function bootDashboard() {
  window.history.replaceState({}, '', '/');
  const ctx = new Context();
  const fibers: ReturnType<CordisContext['plugin']>[] = [];

  for (const module of [
    i18n,
    renderer,
    router,
    appLayout,
    dashboard,
  ]) {
    const fiber = ctx.plugin(module);
    fibers.push(fiber);
    await fiber.await();
  }

  return {
    ctx,
    container: document.createElement('div'),
    async dispose() {
      for (const fiber of fibers.reverse()) await fiber.dispose();
    },
  };
}

describe('dashboard module', () => {
  beforeEach(() => {
    localStorage.clear();
    Object.defineProperty(navigator, 'languages', {
      configurable: true,
      value: ['zh-CN'],
    });
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
  });

  afterEach(() => vi.unstubAllGlobals());

  it('contributes translated navigation alongside ordered business links', async () => {
    const { ctx, container, dispose } = await bootDashboard();
    ctx.slots.inject('sidebar.navigation', () => ctx.slots.register(
      { name: 'sidebar.navigation', id: 'after', order: 10 },
      () => <NavLink to="/after">After</NavLink>,
    ));
    ctx.slots.inject('sidebar.navigation', () => ctx.slots.register(
      { name: 'sidebar.navigation', id: 'before', order: -10 },
      () => <NavLink to="/before">Before</NavLink>,
    ));
    let unmount!: () => void;
    await act(async () => {
      unmount = ctx.uiRenderer.mount(container);
    });
    expect([
      ...container.querySelectorAll('nav a'),
    ].map(link => link.textContent)).toEqual(['Before', '仪表盘', 'After']);
    expect(container.querySelector('nav a[aria-current="page"]')?.getAttribute('href')).toBe('/');

    await act(async () => ctx.i18n.setLocale('en'));
    expect([
      ...container.querySelectorAll('nav a'),
    ].map(link => link.textContent)).toEqual(['Before', 'Dashboard', 'After']);

    await act(async () => unmount());
    await dispose();
  });

  it('opens its contributed workbench after the Dashboard button is clicked', async () => {
    const { ctx, container, dispose } = await bootDashboard();
    let unmount!: () => void;

    await act(async () => {
      unmount = ctx.uiRenderer.mount(container);
    });

    expect(container.querySelector('h1')?.textContent).toBe('仪表盘');
    expect(container.querySelector('button')?.textContent).toBe('打开工作台');
    expect(ctx.appLayout.snapshot().workbenchOpen).toBe(false);

    await act(async () => {
      (container.querySelector('button') as HTMLButtonElement).click();
    });

    expect(ctx.appLayout.snapshot().workbenchOpen).toBe(true);
    expect(container.querySelector('[data-workbench-column]')?.textContent).toContain('仪表盘工作台');

    await act(async () => unmount());
    await dispose();
  });

  it('removes its workbench after leaving the dashboard route', async () => {
    const { ctx, container, dispose } = await bootDashboard();
    ctx.routes.register({
      id: 'settings',
      parentId: 'app-layout',
      path: 'settings',
      Component: () => <h1>Settings</h1>,
    });
    let unmount!: () => void;

    await act(async () => {
      unmount = ctx.uiRenderer.mount(container);
    });
    await act(async () => {
      (container.querySelector('button') as HTMLButtonElement).click();
    });

    expect(container.querySelector('[data-workbench-column]')).not.toBeNull();

    await act(async () => {
      window.history.pushState({}, '', '/settings');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    expect(container.querySelector('[data-workbench-column]')).toBeNull();

    await act(async () => unmount());
    await dispose();
  });
});
