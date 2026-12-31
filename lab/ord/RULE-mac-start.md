# Warm start on Apple silicon, second and last test

Written after the first result (run 53026025622), before this run. There, memory passed and warm start was unanswered:
with 30 starts per build and helper, three byte-identical builds differed by 6.6%, 7.1% and 17.8%, above the 5% cap.
The medians in that run did not show the PR's list to be slower. Resampling its times suggested that 600 rounds bring the
typical spread of equal builds to about 2 to 2.5%. Only the number of rounds changes. Margin, cap and method stay. No third test.
Its memory result stands and is not measured again. The first run's start times are not mixed in.

Same commit (1daf58774c5e), same three lists by checksum, the fresh one reused from that run, built the same way on one
macos-15 arm64 runner. `copy1` and `copy2` are byte copies of `main`. Program checksums are compared with the first run's and
reported; a difference does not stop the run.
Purge, read every file whole, then 600 rounds. Every round starts each helper alone in all five builds, order rotated.
Number: spawn to ready, median of 600.

Per helper, noise = highest minus lowest median of `main`, `copy1`, `copy2`. Limit = the larger of noise and 2% of main's median.
- noise above 5% of main's median: unanswered, which is not a pass;
- otherwise `pr` passes if its median is not above main's by more than the limit, and fails if it is.
The PR's list passes if all three helpers pass. `fresh` is judged the same way, reported apart, and does not decide.
A helper with a failed or missing start is not passed.

Reported for every helper whatever the outcome, and never turning an unanswered helper into a pass:
median of `pr` minus median of `main`, with a 95% interval. The interval is the 2.5th to 97.5th percentile of that difference over
10,000 resamples (seed 1) of whole rounds, in blocks of 20 consecutive rounds because the runner's speed drifts.
The same is given for `fresh`, and for `copy1` and `copy2`, whose true difference is zero, to show how far to trust it.
