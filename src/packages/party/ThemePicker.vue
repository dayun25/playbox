<template>
  <view class="themes" :class="{ undercover }">
    <view role="button" tabindex="0" class="choice mix" :class="{ chosen: !selected }" @tap="emit('pick', '')">
      {{ undercover ? '全部主题随机抽题' : '🎲 随机混合 · 全部主题' }} <text v-if="!selected">✓</text>
    </view>
    <view role="button" tabindex="0"
      v-for="(item, i) in items"
      :key="item"
      class="choice"
      :class="{ chosen: selected === item }"
      :style="{ backgroundColor: undercover ? '' : colors[i] }"
      @tap="emit('pick', item)"
    >
      {{ item }} <text v-if="selected === item">✓</text>
    </view>
  </view>
</template>
<script setup lang="ts">
defineProps<{ undercover?: boolean; items: readonly string[]; selected: string }>();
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
.undercover .choice {
  background: white;
  border: 1px solid #898899;
}
.undercover .chosen {
  background: #e6ddff;
  border: 2px solid var(--ink);
  box-shadow: none;
  transform: none;
  padding-block: 11px;
}
</style>
