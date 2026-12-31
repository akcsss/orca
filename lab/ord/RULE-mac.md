# Start-order list on Apple silicon, written before any run

One macos-15 arm64 runner. All builds come from one commit, #99519's head 1daf58774c5e, and differ only in the list.
- `main`: the list committed on main (a2c9ec99f8a0, `main.order`). `copy1`, `copy2`: byte copies of that build, the control.
- `pr`: the list committed by #99519. `fresh`: recorded on Linux at the same commit, as a release would.

Same four helpers, work and corpus (seed 99) as on Linux. 5 rounds, order rotated, `purge` before each.
Numbers: physical footprint and resident size, summed over the four helpers, 6 s after start and 8 s after work. Resident counts shared pages once per process. Median of 5.
Warm start: spawn to ready, each helper alone, 30 rounds, after purge and reading every file whole. Median.

Noise of a number = highest minus lowest median of the three equal builds, but at least 0.2 MB (memory) or 2% (start).
`pr` passes if none of its numbers is above `main` by more than that noise.
If the noise is above 1 MB after start, 3 MB after work or 5% for start, that number is unanswered, which is not a pass.
`fresh` is judged the same way and reported separately; it does not decide the pull request.
Missing or failed rounds are reported, and the numbers they belong to are not passed. One run, judged once.
