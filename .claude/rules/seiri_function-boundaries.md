# Function Boundaries

> **Precedence**: repository instructions (CLAUDE.md, project rules) > repository conventions > this rule > seiri defaults. Applies when you are writing or moving a function. Push effects outward until they sit in one named place, not until every layer needs a wrapper.

## 1. Inputs arrive as parameters

The signature is the full list of what a function can see: module state read at call time, ambient config, the clock, and the environment are passed in, not reached for. When a dependency genuinely cannot be passed — a framework injects it, a runtime owns it — say so at the function or its file head.

## 2. Effects live at the edge

Functional core, imperative shell: I/O, module-state writes, and mutation of what the caller owns stay in functions whose names announce them, called from the outer layer. Return the new value instead of mutating an argument, or make the mutation the function's stated purpose. A function that both computes and persists is two functions and a caller.

## 3. One file, one exported function

Name a function file for the function it exports, and export that one only; a second export earns its place only when the two cannot be read apart. At most two unexported helpers may share the file, and each helper's implementation body must be 8 lines or fewer; its declaration or signature and enclosing braces do not count. A longer helper is its own file. At most three types, newly defined here; derived types — aliases, narrowings, unions over what already exists — stay with their source, and type-only files are outside this budget. These counts are defaults; a budget this repository declares wins.

## 4. A helper that moves out moves down

Extraction is not relocation to the same shelf. Helpers pulled out of a function do not become its flat neighbors: give the function a directory and file them one level under it — `utils/` or `helpers/` while their only claim is "these serve the function above", renamed for the topic once the set has one. The path states which function is served and which serves.

---

**This rule is working if:** tests call functions without building a world first, and the caller of a helper sits one directory up, every time. **This rule is wrong for you if:** the framework owns the unit (components, route handlers, generated clients) — follow its framework's shape, apply §1 and §2 inside it, and leave the file layout to the convention.
