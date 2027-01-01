# Linux: the whole app's memory, and memory pressure, with the terminal daemon on Node and on Bun

The Linux verdict on the daemon's own idle memory stays failed. This answers two extra questions and does not change it.

**Setup.** The published hourly 1.4.330-hourly.202701010731 (holds #98986), unchanged; only the rollout setting differs. x64 and arm64, 3 free runners each,
4 sessions per runner: node, node2, bun, bun2 (the doubles are controls), order rotated. 5 terminals. The app and its daemon sit in one service group.
Memory is PSS summed over every Orca program, so shared pages count once. Swap is counted apart. Made-up history files only.

**Order of a session.** 6.5 min rest, read; 12 uses; then a limit on the whole group of 700, 550 and 400 MB (1 min each, read, 12 uses 10 s apart);
then 12 times: take every page the kernel can from the daemon and terminal host alone, use; then 12 times: take everything it can from the whole group, use.
A use is: one key, 8 more keys, open a new terminal until its prompt, close it. Then a new session with a new daemon: 2 min, read, the app's own usage and
history calls, read after 1 min, and again 7 min later. At least two helpers must run from orca-runtime in the first of these reads, else the session has no answer for it.

**Value and interval.** Per runner: mean of its two bun sessions minus mean of its two node sessions; 95 % t interval over runners. Session value for times: median of 12 uses
(8 x 12 for later keys). Control: the same with node2 - node and bun2 - bun. Memory is judged per chip, times over all 6 runners (shown per chip too).

**Question 1, whole app.** Better or worse at rest, and with helpers running: the interval is wholly on one side of 0 and the difference is larger than both controls. Else no clear difference.

**Question 2, pressure.**
- What is left: memory the service still holds, and swap used by the group, at the limits 550 and 400 and after each squeeze. Better or worse: interval wholly on one side of 0 and at least 5 MB.
- Price, at 550, 400 and after each squeeze: worse if the interval is wholly above the limit, no noticeable price if it is wholly below, else unanswered.
  Limits: first key 100 ms, new terminal 100 ms, later keys 3 ms or 10 %, whichever is more. A control outside the limit makes that line unanswered.
- The first use after each limit is set is shown, not judged (one sample per session). Keys not drawn in 20 s are counted and shown per arm; they stay in the medians as 20 s.

**Seen before this was written:** two short trials (3 uses; x64 twice, arm64 once). They showed Bun about 30 MB higher at rest, 6 to 12 MB lower with helpers, times alike,
and one key undrawn for 20 s in a Node session after a full squeeze. Trials are not counted.
Missing sessions are reported, a runner needs all four to count.
