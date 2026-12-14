# Keyed task list

This Myelin 0.3 example exercises keyed component uses, component-local state,
browser-owned input state, prepend, and reorder behavior.

```bash
npm run example:keyed:build
node scripts/serve-static.mjs examples/keyed-task-list/dist 4174
```

In the browser console, run `myelin.invoke("reorder")` or
`myelin.invoke("prepend")`. Retained rows keep their component state, focused
element, and user-edited input value while moving to the new semantic order.
