<template>
    <section class="styled"><slot name="head" /><slot v-if="a">x</slot><p :class="{ a }">{{ a }}</p></section>
</template>

<script>
export default { data: () => ({ a: 1 }) }
</script>

<style></style>

<style scoped lang="css">
.styled { color: red }
:slotted(.b) { color: blue }
</style>

<style>
.everywhere { color: green }
</style>
