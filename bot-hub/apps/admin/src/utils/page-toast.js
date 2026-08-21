import { ref } from 'vue';

export const pageToast = ref('');
export const pageToastErr = ref(false);

let timer;

export function showPageToast(text, err = false, durationMs = 3200) {
  pageToast.value = text;
  pageToastErr.value = err;
  clearTimeout(timer);
  timer = setTimeout(() => {
    pageToast.value = '';
  }, durationMs);
}
