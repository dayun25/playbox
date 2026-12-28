<template>
  <view class="picker">
    <view role="button" tabindex="0" class="summary" :aria-expanded="open" @tap="toggle">
      <text>{{ selected ? '第 ' + selected + ' 题' : '随机抽题' }}</text>
      <text>{{ open ? '收起 ↑' : '选择题号 ↓' }}</text>
    </view>
    <view v-if="open">
      <view class="ranges">
        <view role="button" tabindex="0" class="option" :class="{ active: !selected }" @tap="choose(0)">随机</view>
        <view role="button" tabindex="0"
          v-for="(group, i) in questionGroups"
          :key="group.label"
          class="option"
          :aria-pressed="page === i" :class="{ current: page === i }"
          @tap="page = i"
        >{{ group.label }}</view>
      </view>
      <view class="numbers">
        <view role="button" tabindex="0"
          v-for="number in questionGroups[page].numbers"
          :key="number"
          class="option"
          :aria-pressed="selected === number" :class="{ active: selected === number }"
          @tap="choose(number)"
        >{{ number }}</view>
      </view>
    </view>
  </view>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { buildQuestionGroups } from './topics';

const props = defineProps<{ selected: number; count: number }>();
const questionGroups = buildQuestionGroups(props.count);
const emit = defineEmits<{ (event: 'pick', value: number): void }>();
const open = ref(false);
const page = ref(0);
function toggle() {
  if (!open.value) {
    page.value = Math.max(0, questionGroups.findIndex(group => group.numbers.includes(props.selected)));
  }
  open.value = !open.value;
}
function choose(number: number) {
  emit('pick', number);
  open.value = false;
}
</script>

<style scoped>
.picker {
  border-top: 1px dashed #ccc;
  font-weight: 700;
}
.summary {
  min-height: 48px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.ranges, .numbers {
  display: grid;
  gap: 6px;
  grid-template-columns: repeat(3, 1fr);
}
.numbers {
  grid-template-columns: repeat(5, 1fr);
  margin-top: 12px;
}
.option {
  background: #fff;
  border: 1.5px solid var(--ink);
  border-radius: 9px;
  line-height: 44px;
  font-size: 14px;
  text-align: center;
}
.current { background: #c7b4ff; }
.active { background: #e6ddff; box-shadow: inset 0 0 0 1px var(--ink); }
</style>
