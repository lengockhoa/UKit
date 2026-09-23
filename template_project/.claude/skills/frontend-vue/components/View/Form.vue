<template>
  <div class="container-fluid view-form">
    <div class="row mb-3" v-if="title || subtitle">
      <div class="col-12">
        <h3 v-if="title" class="view-form-title mb-1">{{ title }}</h3>
        <p v-if="subtitle" class="view-form-subtitle mb-0">{{ subtitle }}</p>
      </div>
    </div>

    <slot name="before"></slot>

    <div class="row">
      <div class="col-12">
        <slot>
          <PanelFormView
            :workingObj="workingObj"
            :rows="rows"
            :table="table"
            :columns="columns"
            :table_schema="table_schema"
            :allow_edit="allow_edit"
            @reloadData="$emit('reloadData')"
          />
        </slot>
      </div>
    </div>

    <slot name="after"></slot>
  </div>
</template>
<script>
export default {
  props: {
    title: {
      type: String,
      default: "",
    },
    subtitle: {
      type: String,
      default: "",
    },
    workingObj: {
      type: Object,
      default: () => {
        return {};
      },
    },
    rows: {
      type: Array,
      default: () => {
        return [];
      },
    },
    table: {
      type: String,
      default: "",
    },
    columns: {
      type: Array,
      default: () => {
        return [];
      },
    },
    table_schema: {
      type: String,
      default: "",
    },
    allow_edit: {
      type: Boolean,
      default: true,
    },
  },
  emits: ["reloadData"],
};
</script>
<style>
.view-form {
  padding-top: 1rem;
  padding-bottom: 1rem;
}

.view-form-title {
  font-weight: 700;
}

.view-form-subtitle {
  color: #6c757d;
}
</style>
