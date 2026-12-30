<template>
    <article :class="['card', { open }]" @click.self="$emit('pick', name)">
        <header><slot name="head" :name="name" :upper="name.toUpperCase()">{{ name }} (no head)</slot></header>
        <slot v-if="open"></slot>
        <slot v-else name="closed">closed</slot>
        <button class="toggle" @click.stop.prevent="open = !open">toggle</button>
        <input class="model" :value="modelValue" @input="$emit('update:modelValue', $event.target.value)" />
    </article>
</template>

<script>
export default {
    name: "Card",
    props: { name: { type: String, required: true }, modelValue: { type: String, default: "" } },
    emits: ["pick", "update:modelValue"],
    data() {
        return { open: true };
    },
};
</script>
