<template>
  <div class="control-mobile-dropdown">
    <ControlDropdownlist
      v-model="workingValue"
      :name="name"
      :show_key="show_key"
      :required="required"
      :id="id"
      :classes="classes"
      :placeholder="placeholder"
      :icon="icon"
      :multiple="multiple"
      :list="list"
      :disabled="disabled"
    />
  </div>
</template>
<script>
import { v4 as uuidv4 } from "uuid";

export default {
  props: {
    modelValue: {
      type: [String, Array, Number],
      default: "",
    },
    name: {
      type: String,
      default: "",
    },
    show_key: {
      type: Boolean,
      default: false,
    },
    required: {
      type: Boolean,
      default: false,
    },
    id: {
      type: String,
      default: () => {
        return uuidv4();
      },
    },
    classes: {
      type: String,
      default: "",
    },
    placeholder: {
      type: String,
      default: "",
    },
    icon: {
      type: String,
      default: "",
    },
    multiple: {
      type: Boolean,
      default: false,
    },
    list: {
      type: Array,
      default: () => {
        return [];
      },
    },
    disabled: {
      type: Boolean,
      default: false,
    },
  },
  computed: {
    workingValue: {
      get() {
        return this.modelValue;
      },
      set(value) {
        this.$emit("update:modelValue", value);
      },
    },
  },
};
</script>
<style>
.control-mobile-dropdown .ant-select-selector {
  min-height: 44px !important;
  border-radius: 0.5rem !important;
  display: flex !important;
  align-items: center !important;
}

.control-mobile-dropdown .ant-select-selection-search-input,
.control-mobile-dropdown .ant-select-selection-item,
.control-mobile-dropdown .ant-select-selection-placeholder {
  min-height: 40px;
  line-height: 40px !important;
}

.control-mobile-dropdown .ant-select-selection-item-remove {
  display: flex;
  align-items: center;
}
</style>
