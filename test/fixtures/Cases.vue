<!-- What the comparison with Vue's compiler goes through: node scripts/compare.mjs . test/fixtures -->
<script>
export default {
    components: {},
    data: () => ({ a: 1, list: [] }),
}
</script>

<template>
    <!-- texts and spaces -->
    <p>  one {{ a }}  two &lt; &copy; &#39; {{ "}" + `x${b}${`${c}`}` }} </p>
    <pre>
  kept {{ a }}
    </pre>
    <!-- keys count on over v-if beside each other -->
    <b v-if="a">1</b><b v-else-if="b">2</b>
    <i v-if="c">3</i>
    <template v-if="d">text<br /></template>
    <template v-else><slot name="only" /></template>
    <slot v-if="e" name="closed" :x-y="1" v-bind="f">fallback {{ g }}</slot>
    <!-- loops -->
    <template v-for="row in 3" :key="`r-${row}`"><u v-for="col in cols" :key="col" :ref="set" ref="x">{{ row * col }}</u></template>
    <my-row v-for="({ id, nested: [first, ...rest] }, index) of list" :key="id" v-model:open.trim="list[index].open" @update:some-thing="on(id, $event)" @click.native-ish="go" />
    <!-- expressions -->
    <div
        :class="[{ a, 'b-c': !b, [c]: d }, e ? 'f' : `g-${h}`]"
        class="fixed  two"
        style="color: red; background: url(a;b)"
        :style="{ width: w + 'px' }"
        @click="count++; other = { a, b: [a, ...c], fn(x) { return x + y } }"
        @keydown.enter.exact.stop="(e) => { const { target = z, v: [q] } = e; let k = q, m; m = k; return target ? q : outside }"
        @scroll.passive.once="a?.b?.[c]?.(d)"
        @contextmenu.right.prevent
        @custom-event="function named(a, b = c) { return named && a + b + arguments.length }"
        @input="async ({ target: { value } }) => await save(value, typeof value === 'string', /['`]/.test(value))"
    ></div>
    <!-- components and slots -->
    <Transition name="fade"><div v-show="open" v-text="label"></div></Transition>
    <component :is="kind" v-bind="$attrs" v-on="handlers" class="x" @click="a" @click.stop="b">
        <template #[name]="{ item = fallback, ...others }">{{ item }} {{ others }} {{ a }}</template>
        <template v-for="(s, i) in slots" #[s]="p">{{ s }}{{ i }}{{ p }}</template>
        <template v-if="a" #one>1</template>
        <template v-else-if="b" #two>2</template>
        <template v-else #three>3</template>
    </component>
    <keep-alive :max="2"><panel v-slot="{ close }"><button @click="close(a)">x</button></panel></keep-alive>
    <teleport to="body"><div v-tip:top.fast="{ text }" v-focus></div></teleport>
    <!-- v-model -->
    <input v-model.lazy.number="form[field].value" type="number" /><input v-model="x" :type="t" /><input v-model="x" v-bind="rest" />
    <select v-model="x" multiple><option v-for="o in opts" :key="o" :value="o">{{ o }}</option></select>
    <textarea v-model="x"></textarea><input v-model="x" type="checkbox" :true-value="1" /><thing v-model="x" v-model:title="y.z" />
    <svg viewBox="0 0 1 1"><g v-if="a"><path :d="p" /></g></svg>
    <div v-html="raw"></div>
    <input :value disabled :some-prop />
</template>
