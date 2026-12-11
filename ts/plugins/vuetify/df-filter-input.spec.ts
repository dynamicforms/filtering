// @vitest-environment jsdom
import { HtmlString } from '@dynamicforms/vuetify-inputs';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import { createVuetify } from 'vuetify';

import { describe as describeRecord, errorText, parse } from '../../index';
import type { FieldDefinition, FilterRecord } from '../../types';
import { catalogueTranslator } from '../../vectors';

import { DfFilterInput } from './index';

const modalMessage = vi.hoisted(() => vi.fn(() => Promise.resolve('close')));

vi.mock('@dynamicforms/vuetify-modal-form-kit', () => ({ modal: { message: modalMessage } }));
vi.mock('vue-cached-icon', () => ({
  CachedIcon: { props: ['name'], template: '<span class="cached-icon-wrapper" :data-icon="name"></span>' },
}));

const FIELDS: FieldDefinition[] = [
  { name: 'name', label: 'Name', kind: 'text', aliases: ['who'] },
  { name: 'age', label: 'Age', kind: 'number' },
];

const t = catalogueTranslator('en');
const LOCALE = 'en-GB';

function mountInput(props: Record<string, unknown> = {}): VueWrapper {
  return mount(DfFilterInput, {
    props: { fields: FIELDS, t, locale: LOCALE, zone: null, ...props },
    global: { plugins: [createVuetify()] },
    attachTo: document.body,
  });
}

function recordOf(text: string): FilterRecord {
  const { record, error } = parse(text, { fields: FIELDS, locale: LOCALE, zone: null });
  if (error) throw new Error(error.code);
  return record;
}

function messages(wrapper: VueWrapper): string {
  return wrapper.find('.v-messages').text();
}

async function type(wrapper: VueWrapper, text: string) {
  await wrapper.find('input').setValue(text);
}

async function pressEnter(wrapper: VueWrapper) {
  await wrapper.find('input').trigger('keydown', { key: 'Enter' });
}

function emittedRecords(wrapper: VueWrapper) {
  return (wrapper.emitted('update:modelValue') ?? []).map(([record]) => record);
}

afterEach(() => {
  modalMessage.mockClear();
  vi.useRealTimers();
});

describe('DfFilterInput', () => {
  it('labels the input and shows the hint while the text is empty', () => {
    const wrapper = mountInput();

    expect(wrapper.find('label').text()).toBe('Search');
    expect(wrapper.classes()).toContain('df-component');
    expect(messages(wrapper)).toBe(t('filtering.input.hint'));
    wrapper.unmount();
  });

  it('translates with the translatable plugin without t', () => {
    const wrapper = mount(DfFilterInput, {
      props: { fields: FIELDS, locale: LOCALE, zone: null },
      global: { plugins: [createVuetify()] },
    });

    expect(wrapper.find('label').text()).toBe('Search');
    expect(messages(wrapper)).toBe(t('filtering.input.hint'));
    wrapper.unmount();
  });

  it('describes the input by its message row and names the help button', () => {
    const wrapper = mountInput();
    const input = wrapper.find('input');
    const describedBy = input.attributes('aria-describedby');

    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)?.textContent).toBe(t('filtering.input.hint'));
    expect(input.attributes('aria-invalid')).toBeUndefined();
    expect(wrapper.find('button.df-filter-input-help').attributes('aria-label')).toBe('Search help');
    wrapper.unmount();
  });

  it('keeps the message row out of live regions', async () => {
    const wrapper = mountInput();
    const row = document.getElementById(wrapper.find('input').attributes('aria-describedby')!)!;

    await type(wrapper, 'who:ana');
    await type(wrapper, 'age:>soon');
    expect(row.getAttribute('role')).toBeNull();
    expect(row.getAttribute('aria-live')).toBeNull();
    expect(row.closest('[aria-live], [role="alert"], [role="status"]')).toBeNull();
    wrapper.unmount();
  });

  it('announces the applied description or the error once after Enter', async () => {
    vi.useFakeTimers();
    const wrapper = mountInput();
    const status = () => wrapper.find('[role="status"]');

    expect(status().attributes('aria-live')).toBe('polite');
    await type(wrapper, 'who:ana');
    await vi.runAllTimersAsync();
    expect(status().text()).toBe('');

    await pressEnter(wrapper);
    expect(status().text()).toBe('');
    await vi.runAllTimersAsync();
    expect(status().text()).toBe(describeRecord(recordOf('who:ana'), FIELDS, t));

    await type(wrapper, 'who:anabel');
    await vi.runAllTimersAsync();
    expect(status().text()).toBe('');

    await type(wrapper, 'age:>soon');
    await pressEnter(wrapper);
    await vi.runAllTimersAsync();
    const { error } = parse('age:>soon', { fields: FIELDS, locale: LOCALE, zone: null });
    expect(status().text()).toBe(errorText(error!, t));

    await pressEnter(wrapper);
    await nextTick();
    expect(status().text()).toBe('');
    await vi.runAllTimersAsync();
    expect(status().text()).toBe(errorText(error!, t));

    await type(wrapper, '');
    await pressEnter(wrapper);
    await vi.runAllTimersAsync();
    expect(status().text()).toBe('');
    wrapper.unmount();
  });

  it('announces nothing when the live debounce applies the text', async () => {
    vi.useFakeTimers();
    const wrapper = mountInput({ apply: 'live', debounce: 10 });

    await type(wrapper, 'who:ana');
    await vi.runAllTimersAsync();
    expect(emittedRecords(wrapper)).toEqual([recordOf('who:ana')]);
    expect(wrapper.find('[role="status"]').text()).toBe('');
    wrapper.unmount();
  });

  it('describes a parsed text and applies it on Enter', async () => {
    const wrapper = mountInput();
    const description = describeRecord(recordOf('who:ana age:>30'), FIELDS, t);

    await type(wrapper, 'who:ana age:>30');
    expect(messages(wrapper)).toBe(`Press Enter to search: ${description}`);
    expect(wrapper.emitted('update:text')?.at(-1)).toEqual(['who:ana age:>30']);
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();

    await pressEnter(wrapper);
    expect(emittedRecords(wrapper)).toEqual([recordOf('who:ana age:>30')]);
    expect(messages(wrapper)).toBe(description);

    wrapper.unmount();
  });

  it('applies null for an empty text', async () => {
    const wrapper = mountInput({ modelValue: recordOf('ana') });

    await type(wrapper, '   ');
    await pressEnter(wrapper);
    expect(emittedRecords(wrapper)).toEqual([null]);
    wrapper.unmount();
  });

  it('shows the error of the text and keeps the applied record', async () => {
    const wrapper = mountInput({ modelValue: recordOf('ana') });

    await type(wrapper, 'age:>soon');
    const { error } = parse('age:>soon', { fields: FIELDS, locale: LOCALE, zone: null });
    expect(messages(wrapper)).toBe(errorText(error!, t));
    expect(wrapper.find('.v-input').classes()).toContain('v-input--error');
    expect(wrapper.find('input').attributes('aria-invalid')).toBe('true');

    await pressEnter(wrapper);
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
    wrapper.unmount();
  });

  it('applies null for a text with an error when keepRecordOnError is false', async () => {
    const wrapper = mountInput({ modelValue: recordOf('ana'), keepRecordOnError: false });

    await type(wrapper, '"ana');
    await pressEnter(wrapper);
    expect(emittedRecords(wrapper)).toEqual([null]);
    wrapper.unmount();
  });

  it('applies the text after the debounce in live mode', async () => {
    vi.useFakeTimers();
    const wrapper = mountInput({ apply: 'live', debounce: 200 });

    await type(wrapper, 'an');
    await type(wrapper, 'ana');
    vi.advanceTimersByTime(199);
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
    vi.advanceTimersByTime(1);
    expect(emittedRecords(wrapper)).toEqual([recordOf('ana')]);
    await nextTick();
    expect(messages(wrapper)).toBe(describeRecord(recordOf('ana'), FIELDS, t));

    await type(wrapper, '"ana');
    vi.advanceTimersByTime(200);
    expect(emittedRecords(wrapper)).toHaveLength(1);
    wrapper.unmount();
  });

  it('applies at once on Enter in live mode', async () => {
    vi.useFakeTimers();
    const wrapper = mountInput({ apply: 'live' });

    await type(wrapper, 'ana');
    await pressEnter(wrapper);
    expect(emittedRecords(wrapper)).toEqual([recordOf('ana')]);
    vi.advanceTimersByTime(1000);
    expect(emittedRecords(wrapper)).toHaveLength(1);
    wrapper.unmount();
  });

  it('reads the text from v-model:text', async () => {
    const wrapper = mountInput({ text: 'age:>30' });

    expect(wrapper.find('input').element.value).toBe('age:>30');
    await pressEnter(wrapper);
    expect(emittedRecords(wrapper)).toEqual([recordOf('age:>30')]);
    await wrapper.setProps({ text: 'ana' });
    await pressEnter(wrapper);
    expect(emittedRecords(wrapper)).toEqual([recordOf('age:>30'), recordOf('ana')]);
    wrapper.unmount();
  });

  it('clears the text and applies null with the clear button', async () => {
    const wrapper = mountInput({ text: 'ana', modelValue: recordOf('ana') });

    await wrapper.find('.v-field__clearable [role="button"]').trigger('click');
    await nextTick();
    expect(wrapper.emitted('update:text')?.at(-1)).toEqual(['']);
    expect(emittedRecords(wrapper)).toEqual([null]);
    wrapper.unmount();
  });

  it('parses with the given Filtering options', async () => {
    const wrapper = mountInput({ filtering: { limits: { textLength: 3 } } });

    await type(wrapper, 'anabel');
    expect(wrapper.find('input').attributes('aria-invalid')).toBe('true');
    expect(messages(wrapper)).toBe(t('filtering.errors.too_long', { limit: 3 }));
    wrapper.unmount();
  });

  it('leaves Enter on the help button to the button', async () => {
    const wrapper = mountInput({ text: 'ana' });
    const button = wrapper.find('button.df-filter-input-help').element;
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });

    button.dispatchEvent(event);
    await nextTick();
    expect(event.defaultPrevented).toBe(false);
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();

    const inputEvent = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    wrapper.find('input').element.dispatchEvent(inputEvent);
    expect(inputEvent.defaultPrevented).toBe(true);
    expect(emittedRecords(wrapper)).toEqual([recordOf('ana')]);
    wrapper.unmount();
  });

  it('applies the text with the search button as Enter does', async () => {
    vi.useFakeTimers();
    const wrapper = mountInput({ modelValue: recordOf('ana'), text: 'ana' });
    const search = wrapper.find('button.df-filter-input-search');

    expect(search.attributes('aria-label')).toBe('Search');
    expect(search.attributes('title')).toBe('Search');
    expect(search.find('[data-icon="mdi-magnify"]').exists()).toBe(true);
    await search.trigger('click');
    await search.trigger('click');
    expect(emittedRecords(wrapper)).toEqual([recordOf('ana'), recordOf('ana')]);
    await vi.runAllTimersAsync();
    expect(wrapper.find('[role="status"]').text()).toBe(describeRecord(recordOf('ana'), FIELDS, t));
    wrapper.unmount();
  });

  it('applies nothing with the search button while the text has an error', async () => {
    const wrapper = mountInput({ modelValue: recordOf('ana'), text: 'age:>soon' });

    await wrapper.find('button.df-filter-input-search').trigger('click');
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();
    wrapper.unmount();
  });

  it('disables the search and help buttons with the input', () => {
    const wrapper = mountInput({ disabled: true });

    expect(wrapper.find('button.df-filter-input-search').attributes('disabled')).toBeDefined();
    expect(wrapper.find('button.df-filter-input-help').attributes('disabled')).toBeDefined();
    wrapper.unmount();
  });

  it('puts the search button after the input and before the help button', () => {
    const wrapper = mountInput();
    const focusable = [...wrapper.element.querySelectorAll('input, button')].filter(
      (element) => (element as HTMLElement).tabIndex >= 0,
    );

    expect(focusable.map((element) => element.className.split(' ')[0] || element.tagName.toLowerCase())).toEqual([
      'v-field__input',
      'v-btn',
      'v-btn',
    ]);
    expect(focusable[1].classList).toContain('df-filter-input-search');
    expect(focusable[2].classList).toContain('df-filter-input-help');
    wrapper.unmount();
  });

  it('emits the record on every Enter, also when it is unchanged', async () => {
    const wrapper = mountInput({ modelValue: recordOf('ana'), text: 'ana' });

    await pressEnter(wrapper);
    await pressEnter(wrapper);
    expect(emittedRecords(wrapper)).toEqual([recordOf('ana'), recordOf('ana')]);
    wrapper.unmount();
  });

  it('opens the help with the syntax and the fields', async () => {
    const wrapper = mountInput();

    await wrapper.find('button.df-filter-input-help').trigger('click');
    expect(modalMessage).toHaveBeenCalledTimes(1);
    const [title, body] = modalMessage.mock.calls[0] as unknown as [string, HtmlString];
    expect(title).toBe('Searching');
    expect(body).toBeInstanceOf(HtmlString);
    expect(String(body)).toContain('<h3>Columns</h3>');
    expect(String(body)).toContain('<li>Name (also who): Text</li>');
    wrapper.unmount();
  });

  it('gives the help sections the heading level of helpHeadingLevel', async () => {
    const wrapper = mountInput({ helpHeadingLevel: 2 });

    await wrapper.find('button.df-filter-input-help').trigger('click');
    const [, body] = modalMessage.mock.calls[0] as unknown as [string, HtmlString];
    expect(String(body)).toContain('<h2>Columns</h2>');
    expect(String(body)).not.toContain('<h3>');
    wrapper.unmount();
  });
});
