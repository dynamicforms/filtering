import {
  type FieldDensity,
  type FieldVariant,
  HtmlString,
  type VuetifyInputsSettings,
  vuetifyInputsSettingsKey,
} from '@dynamicforms/vuetify-inputs';
import { modal } from '@dynamicforms/vuetify-modal-form-kit';
import {
  type ComponentPublicInstance,
  computed,
  defineComponent,
  h,
  inject,
  onBeforeUnmount,
  onMounted,
  onUpdated,
  type PropType,
  ref,
  watch,
} from 'vue';
import { CachedIcon } from 'vue-cached-icon';
import { VBtn, VTextField } from 'vuetify/components';

import { Filtering, type FilteringOptions } from '../../filtering';
import { stringifyRecord } from '../../record';
import type { FieldDefinition, FilterRecord, ParseResult, Translate } from '../../types';
import { translate } from '../translatable';

import { filterInputHelpHtml, type HelpHeadingLevel } from './help';

/** When the input emits the record of its text: on Enter, or also while the user types, after `debounce`. */
export type FilterInputApply = 'enter' | 'live';

type Parsed = ParseResult | { record: null; error: null };

const defaultFiltering = new Filtering();

/** The Vuetify variant of a vuetify-inputs variant: `inverted` is `solo-inverted`. */
function vuetifyVariant(variant: FieldVariant | undefined) {
  return variant === 'inverted' ? 'solo-inverted' : variant;
}

/** The Vuetify density of a vuetify-inputs density: `inline` is `compact`. */
function vuetifyDensity(density: FieldDensity | undefined) {
  return density === 'inline' ? 'compact' : density;
}

function recordKey(record: FilterRecord | null | undefined): string {
  return record ? stringifyRecord(record) : '';
}

/** Hidden from view, kept in the accessibility tree. */
const VISUALLY_HIDDEN =
  'position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);' +
  'white-space:nowrap;border:0';

/** Milliseconds between emptying the status and writing the announcement, so a repeated text is announced again. */
const ANNOUNCE_DELAY = 100;

/**
 * A text input for filter text. It parses the text against `fields`, shows the description of the
 * parsed filter or the parse error under the field, and emits the record when it is applied. The help button opens
 * the syntax and the fields in a dialog of `@dynamicforms/vuetify-modal-form-kit`.
 */
export const DfFilterInput = defineComponent({
  name: 'DfFilterInput',
  props: {
    /** The fields the text searches. */
    fields: { type: Array as PropType<readonly FieldDefinition[]>, required: true },
    /** The translation function over the shipped catalogue; default `translate` of the `./translatable` export. */
    t: { type: Function as PropType<Translate>, default: undefined },
    /** The locale the text is read in (BCP 47). */
    locale: { type: String, required: true },
    /** IANA zone of dates and times; `undefined` the runtime zone, `null` none. */
    zone: { type: String as PropType<string | null>, default: undefined },
    /** The applied record (v-model). */
    modelValue: { type: Object as PropType<FilterRecord | null>, default: undefined },
    /** The text (v-model:text); without it the input keeps its own text. */
    text: { type: String, default: undefined },
    /** A `Filtering` instance, or the options of one; default the built-in kinds. */
    filtering: { type: Object as PropType<Filtering | FilteringOptions>, default: undefined },
    /** `enter`: Enter applies the text; `live`: the text also applies `debounce` ms after the last change. */
    apply: { type: String as PropType<FilterInputApply>, default: 'enter' },
    /** Milliseconds of `live` apply. */
    debounce: { type: Number, default: 300 },
    /** While the text has an error, the applied record stays; `false` applies `null`. */
    keepRecordOnError: { type: Boolean, default: true },
    /** Default `filtering.input.label`. */
    label: { type: String, default: undefined },
    placeholder: { type: String, default: undefined },
    /** The message under an empty input; default `filtering.input.hint`. */
    hint: { type: String, default: undefined },
    /** Default the `defaultVariant` setting of `@dynamicforms/vuetify-inputs`. */
    variant: { type: String as PropType<FieldVariant>, default: undefined },
    /** Default the `defaultDensity` setting of `@dynamicforms/vuetify-inputs`. */
    density: { type: String as PropType<FieldDensity>, default: undefined },
    clearable: { type: Boolean, default: true },
    disabled: { type: Boolean, default: false },
    /** The heading level of the help sections in the help dialog. */
    helpHeadingLevel: { type: Number as PropType<HelpHeadingLevel>, default: 3 },
  },
  emits: {
    'update:modelValue': (_record: FilterRecord | null) => true,
    'update:text': (_text: string) => true,
  },
  setup(props, { emit }) {
    const settings = inject<VuetifyInputsSettings>(vuetifyInputsSettingsKey, {});
    const t: Translate = (key, params) => (props.t ?? translate)(key, params);

    const instance = computed(() => {
      if (props.filtering instanceof Filtering) return props.filtering;
      return props.filtering ? new Filtering(props.filtering) : defaultFiltering;
    });

    const ownText = ref(props.text ?? '');
    const text = computed(() => (props.text === undefined ? ownText.value : props.text));

    const parsed = computed((): Parsed => {
      if (!text.value.trim()) return { record: null, error: null };
      return instance.value.parse(text.value, { fields: props.fields, locale: props.locale, zone: props.zone });
    });

    const ownRecord = ref<FilterRecord | null>(null);
    const applied = computed(() => (props.modelValue === undefined ? ownRecord.value : props.modelValue));

    /** Emits `record`; unless `always`, only a record that differs from the applied one. */
    function emitRecord(record: FilterRecord | null, always = false) {
      if (!always && recordKey(record) === recordKey(applied.value)) return;
      ownRecord.value = record;
      emit('update:modelValue', record);
    }

    let timer: ReturnType<typeof setTimeout> | undefined;

    function cancelPending() {
      clearTimeout(timer);
      timer = undefined;
    }

    /** Applies the text; `always` (Enter) emits also an unchanged record, so relative operands refresh. */
    function applyText(always = false) {
      cancelPending();
      const result = parsed.value;
      if (result.error) {
        if (!props.keepRecordOnError) emitRecord(null, always);
        return;
      }
      emitRecord(result.record, always);
    }

    watch(parsed, () => {
      if (props.apply !== 'live') return;
      cancelPending();
      timer = setTimeout(() => applyText(), props.debounce);
    });
    onBeforeUnmount(cancelPending);

    function setText(value: string | null) {
      ownText.value = value ?? '';
      emit('update:text', ownText.value);
    }

    function onClear() {
      setText('');
      cancelPending();
      emitRecord(null);
    }

    const errorMessage = computed(() => {
      const { error } = parsed.value;
      return error ? instance.value.errorText(error, t) : undefined;
    });

    const description = computed(() => {
      const { record } = parsed.value;
      return record ? instance.value.describe(record, props.fields, t) : undefined;
    });

    const message = computed(() => {
      const { record } = parsed.value;
      if (!text.value.trim()) return props.hint ?? t('filtering.input.hint');
      if (!record) return undefined;
      const pending = props.apply === 'enter' && recordKey(record) !== recordKey(applied.value);
      return pending ? t('filtering.input.pressEnter', { description: description.value }) : description.value;
    });

    const announcement = ref('');
    let announceTimer: ReturnType<typeof setTimeout> | undefined;

    /** Writes `content` into the status region; emptied first, so the same content is announced again. */
    function announce(content: string | undefined) {
      clearTimeout(announceTimer);
      announcement.value = '';
      if (!content) return;
      announceTimer = setTimeout(() => {
        announcement.value = content;
      }, ANNOUNCE_DELAY);
    }
    onBeforeUnmount(() => clearTimeout(announceTimer));
    watch(text, () => announce(undefined));

    /** Applies the text (Enter, the search button) and announces the applied description or the error. */
    function submit() {
      applyText(true);
      announce(errorMessage.value ?? description.value);
    }

    function onKeydown(event: KeyboardEvent) {
      // Enter on the help button bubbles here; it stays the button's.
      if (event.key !== 'Enter' || event.isComposing || !(event.target instanceof HTMLInputElement)) return;
      event.preventDefault();
      submit();
    }

    // The message row describes the input (aria-describedby) and changes on every keystroke, so it is no live region:
    // `announce` reports an applied text once.
    const field = ref<ComponentPublicInstance | null>(null);
    function silenceMessages() {
      const details = (field.value?.$el as Element | undefined)?.querySelector('.v-input__details');
      details?.removeAttribute('role');
      details?.removeAttribute('aria-live');
    }
    onMounted(silenceMessages);
    onUpdated(silenceMessages);

    function showHelp() {
      const html = filterInputHelpHtml(props.fields, t, instance.value, props.helpHeadingLevel);
      return modal.message(t('filtering.input.helpTitle'), new HtmlString(html));
    }

    return () =>
      h(
        VTextField,
        {
          ref: field,
          class: 'df-component df-filter-input',
          modelValue: text.value,
          label: props.label ?? t('filtering.input.label'),
          placeholder: props.placeholder,
          variant: vuetifyVariant(props.variant ?? settings.defaultVariant),
          density: vuetifyDensity(props.density ?? settings.defaultDensity),
          clearable: props.clearable,
          disabled: props.disabled,
          autocomplete: 'off',
          spellcheck: 'false',
          messages: errorMessage.value ? undefined : message.value,
          errorMessages: errorMessage.value,
          'aria-invalid': errorMessage.value ? 'true' : undefined,
          'onUpdate:modelValue': setText,
          'onClick:clear': onClear,
          onKeydown,
        },
        {
          'append-inner': () => [
            h(
              'span',
              { class: 'df-filter-input-status', role: 'status', 'aria-live': 'polite', style: VISUALLY_HIDDEN },
              announcement.value,
            ),
            h(
              VBtn,
              {
                class: 'df-filter-input-search',
                variant: 'text',
                size: 'small',
                density: 'comfortable',
                icon: true,
                disabled: props.disabled,
                'aria-label': t('filtering.input.search'),
                title: t('filtering.input.search'),
                onClick: submit,
              },
              () => h(CachedIcon, { name: 'mdi-magnify' }),
            ),
            h(
              VBtn,
              {
                class: 'df-filter-input-help',
                variant: 'text',
                size: 'small',
                density: 'comfortable',
                icon: true,
                disabled: props.disabled,
                'aria-label': t('filtering.input.help'),
                title: t('filtering.input.help'),
                onClick: showHelp,
              },
              () => h(CachedIcon, { name: 'mdi-help-circle-outline' }),
            ),
          ],
        },
      );
  },
});
