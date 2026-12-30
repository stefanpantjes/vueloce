<template>
    <div class="app" v-bind="attributes" v-on="{ mouseenter: count }">
        <!-- a comment -->
        <p v-if="n > 2" class="many">many &amp; more: {{ n }}</p>
        <p v-else-if="n === 2">two</p>
        <p v-else>few&nbsp;{{ n }}</p>
        <button id="plus" type="button" @click="n++; log.push(n)">+</button>
        <button id="sort" @click="() => { const by = (a, b) => a.t.localeCompare(b.t); rows = [...rows].sort(by); }">sort</button>
        <button id="drop" @click="rows.splice(0, 1)">drop</button>
        <ul>
            <li v-for="({ id, t }, i) in rows" :key="id" :ref="(e) => (refs[id] = !!e)" :style="{ order: i, color: id % 2 ? 'red' : null }" style="margin: 0">
                {{ i }}: {{ t }} <input :id="`row-${id}`" v-model.trim="rows[i].t" />
                <b v-for="k in 2" v-show="k < n">{{ k * id }}</b>
            </li>
        </ul>
        <template v-for="(v, key, i) in totals" :key="key"><i>{{ key }}</i><u v-if="i">{{ v }}</u></template>
        <card v-for="r in rows" :key="r.id" :name="r.t" v-model="r.note" @pick="picked = $event">
            <template #head="{ upper, name: own }"><h2>{{ upper }} {{ own === r.t }} {{ n }}</h2></template>
            <template v-if="n > 1" #closed>shut {{ n }}</template>
            body {{ r.note }}<em v-text="r.t"></em>
        </card>
        <component :is="n % 2 ? 'section' : 'Card'" name="dynamic" v-highlight:left.big="n">x</component>
        <select v-model="choice"><option v-for="o in ['a', 'b']" :key="o" :value="{ o }.o">{{ o }}</option></select>
        <label><input v-for="o in ['a', 'b']" :key="o" type="radio" :value="o" v-model="choice" />{{ choice }}</label>
        <input id="check" type="checkbox" v-model="checked" value="z" />
        <textarea v-model="text" @keydown.enter.exact="log.push('enter')" @keydown.ctrl.enter="log.push('ctrl')"></textarea>
        <keep-alive><card v-if="n < 3" name="kept" /></keep-alive>
        <pre>
  {{ checked }}
    kept  </pre>
        <div v-html="`<s>${text}</s>`"></div>
        <svg viewBox="0 0 1 1"><path d="M0 0" :fill="color" /></svg>
        <span>{{ log.map((x) => `${x}!`).join() }} {{ picked }} {{ double }} {{ Object.keys(refs).filter((k) => refs[k]).length }}</span>
    </div>
</template>

<script>
import Card from "./Card.vue";

export default {
    name: "App",
    components: { Card },
    directives: { highlight: (el, { value, arg, modifiers }) => el.setAttribute("data-h", `${value} ${arg} ${Object.keys(modifiers)}`) },
    data: () => ({
        n: 1, log: [], picked: "", choice: "b", checked: ["z"], text: "hi", color: "blue",
        rows: [{ id: 1, t: "pear", note: "" }, { id: 2, t: "fig", note: "x" }, { id: 3, t: "apple", note: "" }],
        totals: { a: 1, b: 2 }, attributes: { title: "T", class: "extra" },
    }),
    computed: {
        double() {
            return this.n * 2;
        },
    },
    created() {
        // Not reactive: the template writes in it while it renders
        this.refs = {};
    },
    methods: {
        count() {
            this.log.push("in");
        },
    },
};
</script>
