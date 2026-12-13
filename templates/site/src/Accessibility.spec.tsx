import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from './App';
import type { GuideExtension } from './templates/GuideSite';

const guide: GuideExtension = {
  navigation: [{ label: 'First', href: '/first' }, { label: 'Second', href: '/second' }],
  entries: [
    { title: 'Guide fixture one', detail: 'First page', href: '/first' },
    { title: 'Guide fixture two', detail: 'Second page', href: '/second' },
  ],
  renderPage: path => <h1>{path}</h1>,
};

describe('Keyboard and small-screen access', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/');
  });

  it('keeps one install tab in the tab order and labels the panel as keyboard focus moves', () => {
    render(<App />);
    const codex = screen.getByRole('tab', { name: 'OpenAI Codex' });
    const tablist = codex.closest('[role="tablist"]');
    if (!(tablist instanceof HTMLElement)) throw new Error('Missing harness tab list');
    expect(tablist).toHaveAccessibleName();
    const tabs = within(tablist);
    const first = tabs.getByRole('tab', { selected: true });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(codex).toHaveFocus();
    expect(codex).toHaveAttribute('aria-selected', 'true');
    expect(tabs.getAllByRole('tab').filter(tab => tab.tabIndex === 0)).toEqual([codex]);
    const panel = screen.getByRole('tabpanel', { name: 'OpenAI Codex' });
    expect(codex).toHaveAttribute('aria-controls', panel.id);
    expect(panel).toHaveAttribute('aria-labelledby', codex.id);
    expect(fireEvent.keyDown(codex, { key: 'Tab' })).toBe(true);
    fireEvent.keyDown(codex, { key: 'Home' });
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute('aria-selected', 'true');
  });

  it('focuses the labelled guide search, announces selection, handles Escape and opens the chosen page', () => {
    // jsdom lacks native modal presentation. Exercise the real field, dialog and router handlers.
    const prototype = HTMLDialogElement.prototype;
    const needsModal = typeof prototype.showModal !== 'function';
    if (needsModal) prototype.showModal = function (this: HTMLDialogElement): void { this.open = true; };
    try {
      render(<App extension={guide} />);
      const trigger = screen.getByRole('button', { name: 'Search documentation' });
      trigger.focus();
      fireEvent.keyDown(trigger, { key: 'k', ctrlKey: true });
      const dialog = within(screen.getByRole('dialog', { name: /^Search / }));
      const input = dialog.getByRole('textbox', { name: 'Search documentation' });
      expect(input).toHaveFocus();
      fireEvent.change(input, { target: { value: 'Guide fixture' } });
      expect(dialog.getByRole('status')).toHaveTextContent('Selected Guide fixture one');
      fireEvent.keyDown(input, { key: 'ArrowDown' });
      expect(input).toHaveFocus();
      expect(dialog.getByRole('link', { current: true })).toHaveAttribute('href', '/second');
      expect(dialog.getByRole('status')).toHaveTextContent('Selected Guide fixture two');
      fireEvent.keyDown(input, { key: 'Escape' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(window.location.pathname).toBe('/');
      fireEvent.keyDown(window, { key: 'k', metaKey: true });
      const next = screen.getByRole('textbox', { name: 'Search documentation' });
      fireEvent.change(next, { target: { value: 'Guide fixture two' } });
      fireEvent.keyDown(next, { key: 'Enter' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      const nav = within(screen.getByRole('navigation', { name: 'Primary' }));
      expect(nav.getByRole('link', { current: 'page' })).toHaveAttribute('href', '/second');
    } finally {
      if (needsModal) Reflect.deleteProperty(prototype, 'showModal');
    }
  });

  it('keeps labelled tools, skip navigation and a wrapping full-width mobile navigation row', () => {
    render(<div id="root"><App /></div>);
    const skip = screen.getByRole('link', { name: 'Skip to content' });
    expect(skip).toHaveAttribute('href', '#' + screen.getByRole('main').id);
    const nav = screen.getByRole('navigation', { name: 'Primary' });
    const header = within(screen.getByRole('banner'));
    expect(header.getByRole('button', { name: 'Search documentation' })).toBeEnabled();
    expect(header.getByRole('button', { name: 'Toggle color theme' })).toBeEnabled();
    for (const link of within(nav).getAllByRole('link')) {
      expect(link).toHaveAccessibleName();
      expect(link.tabIndex).toBe(0);
    }

    // jsdom has no layout engine. Check the mobile rules against the rendered navigation landmark.
    const sheet = document.createElement('style');
    sheet.textContent = readFileSync(resolve(import.meta.dirname, 'styles/site.css'), 'utf8');
    document.head.append(sheet);
    try {
      const groups = Array.from(sheet.sheet?.cssRules ?? []).filter((rule): rule is CSSMediaRule => rule instanceof CSSMediaRule);
      const properties = (width: number, selector: string): CSSStyleDeclaration => {
        const query = groups.find(rule => rule.conditionText === '(max-width: ' + width + 'px)');
        const rule = Array.from(query?.cssRules ?? []).find(item => item instanceof CSSStyleRule && item.selectorText === selector);
        if (!(rule instanceof CSSStyleRule)) throw new Error('Missing mobile navigation rule for ' + selector);
        return rule.style;
      };
      const selector = '#root nav[aria-label="Primary"]';
      expect(nav.matches(selector)).toBe(true);
      expect(properties(760, selector).getPropertyValue('flex-wrap')).toBe('wrap');
      expect(properties(600, selector).getPropertyValue('grid-column')).toBe('1 / -1');
      expect(properties(379, selector + ' a').getPropertyValue('flex-basis')).toContain('100% / 3');
      const coarse = groups.find(rule => rule.conditionText.includes('pointer: coarse'));
      expect(coarse?.cssText).toMatch(/nav a,[^{}]+\{[^}]*min-height:\s*var\(--size-touch\)/);
    } finally {
      sheet.remove();
    }
  });
});
