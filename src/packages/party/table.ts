import { ref, onUnmounted } from 'vue';
import { onHide } from '@dcloudio/uni-app';
import { safeNavigateBack } from '@/shared/utils/platform';

export const back = () => safeNavigateBack('/pages/hub/index', true);

export function usePrivateCard() {
  const visible = ref(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  function hide() {
    clearTimeout(timer);
    visible.value = false;
  }
  function toggle() {
    if (visible.value) return hide();
    visible.value = true;
    timer = setTimeout(hide, 15000);
  }
  onHide(hide);
  onUnmounted(hide);
  return { visible, hide, toggle };
}
