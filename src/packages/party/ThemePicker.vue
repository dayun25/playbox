<template>
  <view class="themes">
    <view class="choice mix" :class="{ chosen: !selected }" @tap="emit('pick', '')">
      🎲 随机混合 · 全部主题 <text v-if="!selected">✓</text>
    </view>
    <view
      v-for="(item, i) in items"
      :key="item"
      class="choice"
      :class="{ chosen: selected === item }"
      :style="{ backgroundColor: colors[i] }"
      @tap="emit('pick', item)"
    >
      {{ item }} <text v-if="selected === item">✓</text>
    </view>
  </view>
</template>
<script setup lang="ts">
defineProps<{ items: readonly string[]; selected: string }>();
const emit = defineEmits<{ (event: 'pick', value: string): void }>();
const colors = ['#ffd644', '#7cc4ff', '#c7b4ff', '#8ae5c1'];
</script>
<style scoped>
.themes {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 9px;
  margin: 12px 0;
}
.choice {
  border: 2px solid var(--ink);
  border-radius: 12px;
  padding: 12px 5px;
  font-size: 15px;
  font-weight: 800;
  text-align: center;
}
.mix {
  grid-column: 1 / -1;
  background: white;
}
.chosen {
  box-shadow: 3px 3px 0 var(--ink);
  transform: translate(-1px, -1px);
}
</style>
