<template>
  <div class="chart-box">
    <canvas ref="canvasEl" />
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Chart, registerables } from 'chart.js';

Chart.register(...registerables);

const props = defineProps({
  type: { type: String, required: true },
  data: { type: Object, required: true },
  options: { type: Object, default: () => ({}) },
});

const canvasEl = ref(null);
/** @type {import('chart.js').Chart | null} */
let chart = null;

function render() {
  if (!canvasEl.value) return;
  if (chart) {
    chart.destroy();
    chart = null;
  }
  chart = new Chart(canvasEl.value, {
    type: props.type,
    data: props.data,
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          labels: {
            boxWidth: 12,
            font: { family: "'IBM Plex Sans', sans-serif", size: 11 },
            color: '#64748b',
          },
        },
        tooltip: {
          titleFont: { family: "'IBM Plex Sans', sans-serif" },
          bodyFont: { family: "'IBM Plex Sans', sans-serif" },
        },
      },
      scales: props.type === 'doughnut' || props.type === 'pie'
        ? undefined
        : {
            x: {
              grid: { color: 'rgba(15,23,42,0.06)' },
              ticks: { color: '#64748b', font: { size: 11 } },
            },
            y: {
              beginAtZero: true,
              grid: { color: 'rgba(15,23,42,0.06)' },
              ticks: { color: '#64748b', font: { size: 11 }, precision: 0 },
            },
          },
      ...props.options,
    },
  });
}

onMounted(render);
watch(() => [props.type, props.data, props.options], render, { deep: true });
onBeforeUnmount(() => {
  if (chart) chart.destroy();
});
</script>

<style scoped>
.chart-box {
  position: relative;
  width: 100%;
  height: 240px;
}
</style>
