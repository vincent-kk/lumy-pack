---
'@lumy-pack/scene-sieve': patch
---

The ANALYZING progress of a split video now reaches 100 from the segment weights. Each segment is weighted by its share of the planned segment durations, so an input whose final stretch holds no sampling slot no longer stops short of 100. For example, a 301-second input with the default 300-second segments stopped at 99.67.
