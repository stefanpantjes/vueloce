<template>
    <section class="styled"><slot name="head" /><slot v-if="a">x</slot><p :class="{ a }">{{ a }}</p></section>
</template>

<script>
export default { data: () => ({ a: 1 }) }
</script>

<style></style>

<style scoped lang="css">
.styled { color: red }
.styled > p.a { color: blue }
</style>

<style>
.everywhere { color: green }
</style>
