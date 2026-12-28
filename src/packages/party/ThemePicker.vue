<template>
  <view class="themes" :class="{ undercover }">
    <view role="button" tabindex="0" class="choice mix" :class="{ chosen: !selected }" @tap="emit('pick', '')">
      {{ undercover ? '全部主题随机抽题' : '全部主题' }} <text v-if="!selected">✓</text>
    </view>
    <view role="button" tabindex="0"
      v-for="(item, i) in items"
      :key="item"
      class="choice"
      :class="{ chosen: selected === item }"
      @tap="emit('pick', item)"
    >
      {{ item }} <text v-if="selected === item">✓</text>
    </view>
  </view>
</template>
<script setup lang="ts">
defineProps<{ undercover?: boolean; items: readonly string[]; selected: string }>();
const emit = defineEmits<{ (event: 'pick', value: string): void }>();
</script>
<style scoped>
.themes {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 9px;
  margin: 12px 0;
}
.choice {
  background: white;
  border: 1px solid #898899;
  border-radius: 12px;
  padding: 12px 5px;
  font-size: 15px;
  font-weight: 800;
  text-align: center;
}
.mix { grid-column: 1 / -1; }
.chosen {
  background: #a6f2cd;
  border: 2px solid var(--ink);
  padding-block: 11px;
}
.undercover .chosen { background: #e6ddff; }
</style>
