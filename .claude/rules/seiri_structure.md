# Structure

> **Precedence**: repository instructions (CLAUDE.md, project rules) > repository conventions > this rule > seiri defaults. Directions only: concrete limits this repository or its architecture tooling declares win. Applies when the change will land in version control; prefer structural moves at natural seams, not mid-task.

## 1. Dependencies form a DAG

Break a cycle by extracting the shared piece into a third unit, inverting one edge behind an interface or event (DIP), or merging the two honestly. Trace the edges you touched; do not certify acyclicity by tooling you have not run.

## 2. Group by purpose before minimizing depth

Group related files in subdirectories named for their topic or responsibility, including inside directories such as `utils/` and `helpers/`. When adding a file, reuse its topic's directory or create one for a distinct responsibility. Flatten only levels that add no topic, ownership or role boundary: a level that separates a directory's modules from the code supporting them earns its place even when it names no topic, and topic names continue inside it. A single child alone is not a reason to collapse a directory.

## 3. Cohesion splits, complexity compresses

SRP: parts of a unit that share no state or purpose split where the seams already show. Compress a unit that branches beyond what a reader can simulate: Extract Function, replace condition ladders with tables or dispatch, name the phases. Recurring growth in one file is a responsibility wanting out — split along that seam, never at an arbitrary line count.

---

**This rule is working if:** directory names reveal responsibilities, call chains rarely reverse direction, and splits land at recognizable seams. **This rule is wrong for you if:** the tree is vendored or generated — change the generator or leave it be.
