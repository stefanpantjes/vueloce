<script setup>
import { ref } from "vue"
const n = ref(1)
</script>

<template>
    <p class="setup">{{ n }}</p>
</template>

<style scoped>
.setup { color: green }
</style>
