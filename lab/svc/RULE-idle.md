# Idle memory of the Linux terminal service with #99519 and #98986, written before the run

App: hourly v1.4.330-hourly.202612312101 deb (main 0cf5970aac3d). All programs are built on the same machine from main ebdd6b69b2a9, which has the same daemon source:
`old` = the start-order list from before #99519, `new` = a list recorded by the release step (what ships today), `trim` = #98986 (18d1f84bfadb, parent ebdd6b69b2a9) with its own recorded list.
Each replaces the installed orca-runtime for its session, so sharing between Orca's programs is as shipped. `node` and `node2` = today's daemon, twice, the control; they run beside `new`.
3 runners per chip, all five arms on each, rotated. New profile, empty page cache, restart, 5 terminals. Value = PSS of daemon + terminal host + Orca programs they start, at 6.5 min idle (60 s is reported).
Difference per runner = arm - mean of node and node2, 95 % t interval.
PASS (Bun saves memory) = interval wholly below -5 MB, the same limit as before. FAIL = interval wholly above 0. Anything else = no clear saving. `new` and `trim` are judged apart, each chip apart.
Also reported: new - old, trim - new, own memory and droppable file pages. If |node - node2| averages above 5 MB the chip is unanswered.
A failed session is reported and leaves that chip unanswered; a harness fault is named and that runner run again once. No limit changes after the run.
