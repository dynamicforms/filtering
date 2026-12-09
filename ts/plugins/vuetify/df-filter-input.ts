import {
  type FieldDensity,
  type FieldVariant,
  HtmlString,
  type VuetifyInputsSettings,
  vuetifyInputsSettingsKey,
} from '@dynamicforms/vuetify-inputs';
import { modal } from '@dynamicforms/vuetify-modal-form-kit';
import { computed, defineComponent, h, inject, onBeforeUnmount, type PropType, ref, watch } from 'vue';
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

/**
 * A text input for filter text (FLT-FLD-006). It parses the text against `fields`, shows the description of the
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

    function onKeydown(event: KeyboardEvent) {
      // Enter on the help button bubbles here; it stays the button's.
      if (event.key !== 'Enter' || event.isComposing || !(event.target instanceof HTMLInputElement)) return;
      event.preventDefault();
      applyText(true);
    }

    const errorMessage = computed(() => {
      const { error } = parsed.value;
      return error ? instance.value.errorText(error, t) : undefined;
    });

    const message = computed(() => {
      const { record } = parsed.value;
      if (!text.value.trim()) return props.hint ?? t('filtering.input.hint');
      if (!record) return undefined;
      const description = instance.value.describe(record, props.fields, t);
      const pending = props.apply === 'enter' && recordKey(record) !== recordKey(applied.value);
      return pending ? t('filtering.input.pressEnter', { description }) : description;
    });

    function showHelp() {
      const html = filterInputHelpHtml(props.fields, t, instance.value, props.helpHeadingLevel);
      return modal.message(t('filtering.input.helpTitle'), new HtmlString(html));
    }

    return () =>
      h(
        VTextField,
        {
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
          'prepend-inner': () => h(CachedIcon, { name: 'mdi-magnify' }),
          'append-inner': () =>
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
        },
      );
  },
});
