# planview

[![CI](https://github.com/MightJason/planview/actions/workflows/ci.yml/badge.svg)](https://github.com/MightJason/planview/actions/workflows/ci.yml)

**Try it: https://mightjason.github.io/planview/**

A small web page for reading PostgreSQL query plans. You paste the output of `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` and it shows the plan as a tree, with a bar for how much time each step spent on its own, and a list of the usual problems.

I wrote it because the raw JSON is hard to read once a query has more than a few joins, and the number that matters (time spent in a step itself, not counting what's below it) isn't in the output at all. You have to work it out.

Everything runs in the browser. Nothing gets uploaded, which matters because plans can contain table names and filter values.

## What it flags

- **Slow steps**: any step that takes 30% or more of the total time.
- **Bad row estimates**: the planner expected N rows and got 10x more or fewer. It only flags the lowest step where the estimate goes wrong, since a bad estimate on a table scan shows up again in every join above it.
- **Seq scans that throw away most of what they read**: a sign an index is missing.
- **Sorts and hash joins that spill to disk**: usually means `work_mem` is too small for the query.
- **Nested loops whose inner side runs thousands of times.**

If you paste a plan without `ANALYZE`, it falls back to the planner's cost numbers and tells you that's what it did.

## The part that took the most thought

Postgres reports `Actual Total Time` per loop, and it includes the time of every step below it. So to get a step's own time you multiply by `Actual Loops` and subtract the children. If you forget the loops part, the inner side of a nested loop looks almost free, when it's often where nearly all the time goes. The "Nested loop gone wrong" example shows this: the inner index scan is 0.075 ms per loop, but it runs 12,000 times, so it's 900 ms of a 950 ms query.

I also had to handle two cases that produced false alarms in my first version:

- Under a `LIMIT`, reading fewer rows than planned is normal (it stops early), so that isn't flagged as a bad estimate.
- In a query that takes a couple of milliseconds, no step is "slow" even if it's 90% of the time.

## Running it

It's plain HTML and JavaScript with no build step and no dependencies. Because it uses ES modules, opening `index.html` straight from disk won't work in most browsers, so serve the folder:

```bash
python -m http.server 8000      # then open http://localhost:8000
npm test                        # tests use Node's built-in test runner
```

The analysis code is in `src/analyze.js` and doesn't touch the DOM, so it's tested on its own. The page itself is `src/app.js`.

## Limitations

- Only JSON format. The default text format would need its own parser.
- It doesn't look at `BUFFERS` output yet (cache hits vs reads), which would be the next thing I'd add.
- The example plans are written by hand to look like real Postgres output. They're not from a real database.
