# Available players: the math and the evidence

This page is the one place for how the available players are ordered: the design, the math, the reasons and the evidence. Analytics and `get_daily_report` read the same result from [the same code](#where-the-code-is). The examples use made-up players. The historical tests use one private league.

## In short

**This week** answers one question: with one open roster spot, how many more categories would the team expect to win if this player is added first?

1. **Project** both teams' finals: score now, plus each healthy player's season average times the games they should play.
2. **Measure luck.** The swing is how far the gap between the two finals usually moves.
3. **Turn both into a chance:** `chance = Φ(gap ÷ swing)`.
4. **Weigh the categories** to search quickly: `weight = closeness × impact`. Close categories that one player can move count most.
5. **Plan the spot** for every number of adds up to the limit: this player first, then the best available players.
6. **Score each plan** by the sum of the changes in chance. That sum is the number shown and the order of the list.

**Rest of season** is a player's mean per-game score over the unpunted categories, in standard deviations, each category counting the same.

Four rules to remember:

- Weights only *find* plans. The change in chances *ranks* them.
- Add limits are ceilings, never targets. Equal value goes to fewer adds.
- What couldn't be read is unknown, never zero and never a guess.
- The app gives facts. It names no later add and nobody to drop.

| To learn | Read |
| --- | --- |
| Why it was built this way, and what was rejected | [Design choices](#design-choices) |
| The formulas | [Projected finals](#projected-finals), [Swing](#swing), [Chance and ties](#chance-and-ties), [Weight](#why-weight--closeness--impact) |
| How a spot is planned | [Add limits](#add-limits), [Planning the spot](#planning-the-spot) |
| What users and agents see | [On the screen and in the report](#on-the-screen-and-in-the-report) |
| Whether it works, and where it doesn't | [Evidence](#evidence), [Known limits](#known-limits) |
| How to check or change it | [Repeating the tests](#repeating-the-tests), [Where the code is](#where-the-code-is) |

## What each list answers

**This week** estimates how many more categories the team would win by using one open spot through the end of the matchup. For each candidate, the planner compares leaving the spot empty with the best plan it found starting with that player. Both forecasts use the same snapshot.

```math
S = \sum_{c \,\in\, \text{unpunted}} \left[ \Phi\!\left(\frac{g_c + \Delta g_c}{s_c}\right) - \Phi\!\left(\frac{g_c}{s_c}\right) \right]
```

`g` is the projected final gap, `s` is its standard deviation (the swing), and `Δg` is the change from the whole plan. `Φ` is the standard normal cumulative distribution function. [Chance and ties](#chance-and-ties) covers zero swing and missing values.

The list sorts by `S`, the expected category wins added. For example, moving two chances from 40% to 65% and from 55% to 70% adds 0.25 + 0.15 = 0.40 expected category wins. These changes add up even when categories move together. Estimating the probability of winning the whole matchup would also require their joint distribution.

The [player detail](#example-how-one-players-numbers-add-up) separates the first player's contribution from later gains. It names neither a drop nor a later pickup. The estimate assumes a free spot and excludes the value of any player dropped to make room.

**Rest of season** ranks players to keep. [`playerScore`](../../shared/domain/pickup-ranking.ts) averages their standard-deviation scores across unpunted categories with equal weights. This keeps the ranking independent of this week's schedule and opponent.

**Who is listed.** Players Yahoo marks out for the season (`OFS`) are in neither list. Today both lists also need 4 games played this season, and This week leaves out players tagged out for now, who stay in Rest of season. Each list shows its first 20 players at most, and counts whom it left out, once, by reason. Both show season averages. The planner has its own checks: it leaves a player out, with the reason, when they are out, have no night that fits, have no games played, or when their schedule, average or a counted stat wasn't read.

## Design choices

| Choice | Why |
| --- | --- |
| Order This week by category wins added | A matchup is won category by category. Help in a close category is worth more than help in one already decided |
| Rest of season keeps equal weights | A player kept for months should help across the board, whatever this week's opponent. [Tests](#rest-of-season) found no clear gain from weights |
| Plan one open spot, not one player | Managers stream: they add, drop and add again within the week's limit. Whoever looks for a pickup already has someone to drop, so the spot is taken as open |
| Plan over the whole add limit | The best first player can depend on who can follow. Using fewer adds is always allowed |
| Search with weights, score with chances | Weights make the search fast. Scoring with chances makes the order and the number shown the same thing |
| Players tagged out count as zero, on both teams | The largest single gain in [the forecast test](#does-the-forecast-hold-up). Nothing else about one player's health is guessed |
| The swing comes from the players left | It shrinks as games are played and differs by category. Its constants come from public box scores, not from tuning on a league |
| No order when a limit can't be read | Counting it as one add would show a guess as a fact |
| No later add or drop is named | Whom to add or drop is the manager's judgment |
| Season averages, no shading | The lists are already ordered, and season averages are what the plan uses |

Rejected, or left for later:

| Idea | Decision |
| --- | --- |
| A control for choosing a smaller add budget | Withdrawn. The line above the list already shows the best value for every number of adds |
| Predicting one player's injury or rest | Left out. Yahoo's out tag and one measured play rate only |
| Weights from all-play strength | Not used. This week depends on the real opponent, and for Rest of season weighting toward strengths did worst |
| Naming later adds, or whom to drop | Left out. That is advice, and the app gives facts |
| A second sortable column | Left out. Both orders found equally good players |
| Storing live forecasts to check later | Left out. The app doesn't store Yahoo data |
| Changing the trade tool | Left out. It keeps its own equal-weight score |

Related work: [Rosenof's G-score](https://arxiv.org/abs/2307.02188) adds week-to-week luck to z-scores, and [H-scoring](https://arxiv.org/abs/2409.09884) adjusts category weights to the team while drafting. Only their abstracts were read, and no formula here comes from them.

## Terms, units and signs

| Term | Meaning | Unit |
| --- | --- | --- |
| `g`, gap | My projected final minus the opponent's, turned so that more is better. For turnovers it is theirs minus mine | The category's own (points, or a fraction for a percentage) |
| `s`, swing | How far luck usually moves the gap: its standard deviation | Same as the gap |
| `p`, chance | `Φ(g / s)`, the chance to win the category with a tie as half a win | 0 to 1 |
| Closeness | `exp(−½ (g / s)²)`: 1.00 when level, 0.61 at one swing, 0.14 at two | 0 to 1 |
| Spread | The standard deviation between rostered players' per-game numbers, worked out live from the league (`scoringPool`). For a percentage it is in makes | Per game |
| `z`, strength | One game's production from an **empty slot**, in spreads | Spreads |
| `w`, weight | Closeness × spread ÷ swing | Chance per spread, up to a constant |
| Run | One or more nights in a row covered by one added player | Nights |
| Plan | One player's run, then any later runs | |
| Cap | The most adds a plan may use. A ceiling, never a target | Adds |

A percentage is always makes over attempts. A punted category has weight 0 and is left out of `S`. A punt never changes a projected final or a chance.

## Projected finals

For each team and counting stat:

```math
\text{final} = \text{score now} + \sum_{\text{healthy players}} G \cdot f(G) \cdot m
```

`G` is the player's games left that fit the lineup, `m` the season average per game, and `f(G)` the share of scheduled games that regulars really play.

- **Player by player, on both teams.** Healthy bench players fill open starting slots on both. When more players have a game than fit, the best by one game across every category start. Don't take the team's pace and subtract injured starters: a pace already missing them would lose them twice.
- **Out means zero.** A player Yahoo lists as out adds nothing, on either team, until Yahoo lifts the tag. Nothing else about one player's health is predicted.
- **An injured or inactive slot means zero too.** A player in an IL or NA slot can't start, so they add nothing and fill no open slot, even when healthy.
- **A live game** counts the stats already in the score once, plus the unplayed share of the average. That share gets no play rate, because the player is already playing. Its luck and uncertain average still count in the swing. Overtime leaves nothing unplayed.
- **No average yet.** A player with no game this season adds nothing and is named. An average, schedule or lineup that couldn't be read leaves the week without a forecast, never a zero.
- **Percentages** project makes and attempts separately and divide at the end.
- **Season averages**, not the last 30 days; see [the forecast test](#does-the-forecast-hold-up).

### Play rate

Measured on every 2025-26 game, for players with at least 15 games and 18 minutes a game who had played their team's last game:

| Games left | Share played `f` | Variance of the number played `V` |
| --- | --- | --- |
| 1 | 0.911 | 0.0811 |
| 2 | 0.894 | 0.2539 |
| 3 | 0.884 | 0.5093 |
| 4 | 0.872 | 0.8509 |
| More than 4 | 0.872 | `V(4) × (G / 4)²` |

With one game left this rests on 10,331 cases. Players who had just missed three or more games played only 14% to 19% of their next ones, which supports counting an out player as zero.

## Swing

Three things can move a player's remaining total `X` away from `μ m`, where `μ = G f` is the expected number of games:

1. **Game luck.** One game varies around the player's true average with variance `v`. Over `μ` expected games that is `μ v`.
2. **An uncertain average.** `m` comes from only `n` games, so the true average has variance `v / n` around it.
3. **Missed games.** The number of games played, `N`, has mean `μ` and variance `V`.

Write `X` as `N` games at the true average `M` plus game luck, with `M` and `N` independent:

```math
\mathrm{Var}(X) = \mu v + E[N^2]\,E[M^2] - \mu^2 m^2
= \mu v + (\mu^2 + V)\left(m^2 + \frac{v}{n}\right) - \mu^2 m^2
```

```math
\mathrm{Var}(X) = \underbrace{\mu v}_{\text{game luck}} + \underbrace{(\mu^2 + V)\frac{v}{n}}_{\text{uncertain average}} + \underbrace{V m^2}_{\text{missed games}}
```

Players are treated as independent, so a category's swing is the square root of the sum over the players left on **both** teams.

**For a percentage** `P = M / A`, a small change moves it by about `(ΔM − P ΔA) / A`. So `v` is the one-game variance of makes above expectation on the same attempts, the missed-games term uses `makes − P × attempts` in place of `m`, and the team's sum is divided by its projected attempts squared. Each team uses its own projected `P` and `A`.

**Example.** A player averages 5 assists over 25 games with 3 games left. `μ = 3 × 0.884 = 2.652` and `v = 1.348 × 5^1.0015 = 6.757`. Game luck is 17.92, the uncertain average 2.04 and missed games 12.73. The player adds 32.69 to the variance, a swing of 5.7 assists alone.

### One-game luck

`v = a × x^b`, where `x` is the player's average per game, or their **attempts** per game for a percentage (at least 0.1). Fitted on every 2025-26 box score, for players with at least 25 games:

| Category | `a` | `b` |
| --- | --- | --- |
| 3PM | 1.225 | 0.978 |
| PTS | 4.869 | 0.858 |
| REB | 1.585 | 0.971 |
| AST | 1.348 | 1.002 |
| STL | 1.087 | 0.933 |
| BLK | 1.158 | 1.054 |
| TO | 1.090 | 0.942 |
| FG% | 0.260 | 0.946 |
| FT% | 0.196 | 0.943 |

How to fit it again: for each player take the average and the sample variance of the stat (for a percentage, of `makes − league rate × attempts`). `b` is the slope of log variance on log average. Then `a = Σ variance ÷ Σ average^b`, which keeps the total variance right. The play rates and these constants come from public box scores (read from ESPN), not from Yahoo, and were not tuned on the test league. [`game-luck.ts`](../../shared/domain/game-luck.ts) holds the exact values, and those for the other categories a league can count, measured the same way. Counts that happen at most once a game, such as a double-double, use `x (1 − x)`. Technical and flagrant fouls weren't measured and use `x`.

There is no added constant that only pulls chances toward 50%. The remaining overconfidence is a [known limit](#known-limits).

## Chance and ties

The final gap is a sum of many small, separate pieces, so it is treated as normal with mean `g` and standard deviation `s`:

```math
p = P(\text{win}) + \tfrac12 P(\text{tie}) \approx \Phi(g/s)
```

`Φ` already includes the half credit, so **don't add it again**. A tie in whole numbers sits between −½ and +½. Averaging the chance of finishing above it, `Φ((g − ½)/s)`, with the chance of reaching it, `Φ((g + ½)/s)`, is approximated by `Φ(g/s)`. The approximation is less reliable when a single event is large relative to the swing. For example, at a gap and swing of 0.5 each, the two-boundary average is about 0.739, while the implemented continuous estimate is about 0.841.

| Case | Result |
| --- | --- |
| Swing is 0 | The finals are compared directly: 1, 0.5 or 0. Weight 0 |
| No projected attempts on a side | The percentage is unavailable, and left out before and after the plan. Never 0 |
| A number wasn't read | The category is unavailable, with the reason |
| Punted | Weight 0, and not in `S` |
| All categories punted, or none of the unpunted categories has a forecast | No order (`all-punted` or `no-forecast`) |
| No available player can change a chance | No order (`settled`) |
| No opponent this week | No chances, plan or add limits. The report lists players by their mean one-game value over the unpunted categories, equally weighted, times the nights that fit an open slot |

**On screen** a chance reads 0% or 100% only when the category is settled. Any other chance from 99.5% up reads `>99%`, and below 0.5% reads `<1%`. A chance an added player moves is never settled, because they still have games to play. The labels do not change the underlying chance or the order. The weekly outlook's final difference is the same projected gap `g`, and it is called likely decided from 1.5 swings, a chance of about 93% or more for the leader.

## Why weight = closeness × impact

How much does a little more production help? Differentiate the expected category wins `W = Σ Φ(g/s)`, holding the swing fixed:

```math
\frac{\partial W}{\partial g_c} = \frac{1}{s_c}\,\phi\!\left(\frac{g_c}{s_c}\right) = \frac{1}{\sqrt{2\pi}}\cdot\frac{1}{s_c}\,e^{-\frac12 (g_c/s_c)^2}
```

One game moves a counting category's gap by `z × spread`. So one game is worth about

```math
\Delta W \approx \frac{1}{\sqrt{2\pi}} \sum_c w_c z_c, \qquad
w_c = \underbrace{e^{-\frac12 (g_c/s_c)^2}}_{\text{closeness}} \times \underbrace{\frac{\text{spread}_c}{s_c}}_{\text{impact}}
```

Neither part is a chosen knob. Closeness is the height of the normal curve: how fast the chance moves. Impact is how much one player can move a category against its luck.

For a percentage, a game's production is `makes − P × attempts` with the team's projected `P`, because that is the slope of makes over attempts. The result is also divided by the team's projected attempts. Volume therefore counts: a good shooter on many attempts helps more than a better one who rarely shoots.

The planner compares games by `Σ w z ÷ Σ w` over unpunted categories. Dividing by `Σ w` only changes the scale, never an order. Strength is measured from an empty slot, not from the average rostered player, because the spot would otherwise produce nothing; measured from the average, a below-average player's extra game would look harmful.

### Example: three categories

| | Gap | Swing | Spread | Chance | Closeness | Impact | Share of weight |
| --- | --- | --- | --- | --- | --- | --- | --- |
| AST | +3 | 15 | 2.0 | 57.9% | 0.98 | 0.133 | 53% |
| 3PM | −4 | 10 | 1.0 | 34.5% | 0.92 | 0.100 | 38% |
| STL | +9 | 6 | 0.4 | 93.3% | 0.32 | 0.067 | 9% |

Steals are nearly won, so they barely count, although a steal still adds a little.

### Why weights don't set the final order

A weight measures how fast a chance changes at the current gap. Several games can move a category from close to nearly decided, so applying the initial slope to the whole plan can overstate its value. The search uses weights to propose runs and recalculates each chance to score the plan.

With one add, `S` covers the first player's run. With more adds, it includes any later runs. The list always sorts by the same quantity the user sees. Each comparison keeps the initial swing fixed so that extra games affect the projected totals without changing the uncertainty scale. [Testing a new swing for each pickup](#does-the-order-find-better-players) showed no clear advantage.

**Percentage example.** A team projected at 80 of 100 free throws (.800) adds a player projected at 6 of 10. The new rate is 86 of 110, or .782. It is never the average of .800 and .600. Against an opponent at .780 the gap falls from .020 to .002. Zero added attempts change nothing.

## Add limits

```math
K = \min(\text{adds left this week},\ \text{adds left this season},\ \text{nights with an open slot})
```

- Each league limit is **limited** to a number or **unlimited**. **Unreadable** describes a failure to obtain it. What's left is `max(0, limit − used)`. Unlimited terms are skipped, so with neither limit the open nights decide.
- **Nights** are the open nights at least one available player would fill. An open slot nobody can take can't use an add.
- **Zero isn't unlimited.** With none left and an eligible night, the planner keeps the actual allowance at zero and evaluates a one-add preview marked `hypothetical`. Without an eligible night it returns `no-usable-night` instead.
- **Unreadable is an error, never a guess.** This week then shows no order and says why. Rest of season still works. One unreadable limit is enough, whatever the other says. A limit is also unreadable when the team's count of adds used is missing, or Yahoo gave it for another scoring week.
- **Season:** Yahoo leaves the number out when there is no limit. That was so in 15 of 16 leagues checked, and teams there made up to 108 adds. In the one league with a limit, three teams stopped exactly at it.
- **Week:** every league checked had a number, 4 or 5. Until a real league with no weekly limit has been recorded, a missing weekly number is unreadable.
- A 14-day matchup shares one weekly limit.
- The result names every term that decides the cap (`addAllowance`).

## Planning the spot

### Which nights count

A night counts for a player when their NBA team plays, the game hasn't tipped off, and the game fits a slot left open at one of their positions without moving out a starter. Tonight counts only when the league lets an add count the same day. A waiver player counts from the day they clear. Added players count at a flat **90%** play rate, applied once.

A **legal run** covers nights `i` to `j − 1` and has at least one game that counts. Runs never overlap, so a night is never counted twice. A plan may wait before a run, and may stop early.

A player the plan drops goes on waivers, so a later run can use them again only from the day the next player took over plus the league's waiver days. When those days are unknown, they don't come back in the same plan. The replay let dropped players straight back. That made no difference to the first player on any of 233 mornings with 1 to 4 adds and a one-day waiver; with a two-day waiver the first player changed on 6% of the mornings with 3 or 4 adds, and the best total fell by at most 0.06.

### The search

Let `v(p, d)` be player `p`'s value on night `d` (0 when it doesn't count), and `B(i, j)` the best player for a run:

```math
B(i,j) = \max_p \sum_{d=i}^{j-1} v(p,d)
```

`F(k, i)` is the most value from night `i` on with at most `k` adds, where `D` is the end of the matchup:

```math
F(0,i) = F(k,D) = 0, \qquad
F(k,i) = \max\Big( \underbrace{F(k,i{+}1)}_{\text{wait}},\ \max_{j>i}\big[B(i,j) + F(k{-}1,j)\big] \Big)
```

Each player's own plan forces them in first, with a run that starts on a night they play:

```math
V_k(p) = \max_{i<j}\Big[ \textstyle\sum_{d=i}^{j-1} v(p,d) + F(k{-}1,j) \Big]
```

For every number of adds `k` from 1 to `K`:

1. Build each player's plan from `V_k` with the starting weights.
2. Score it, **and every shorter version of it**, with `S`.
3. For the 12 players with the best scores so far, plan again. After each run, recompute the gaps and the weights with the production added so far, then choose the next run. Score these plans and their shorter versions too.
4. Keep each player's best plan over every `k` so far.

The recurrence proposes runs. If a fixed-weight plan brings back a dropped player too early, `withFixedWeights` preserves the legal prefix and recomputes the suffix with the return blocked until clearance. For budgets above one, `withNewWeights` keeps the first run and updates the continuation after each run. The shortlist uses the best gain so far, then numeric player ID. The final ranking also considers the number of adds.

When a weighted game value is unavailable, the search falls back to equal weights over known, unpunted categories, then zero if that score is unavailable too. Direct rescoring still decides the gain. `planStreaming` returns `settled` when every candidate's best rounded gain is zero. This is a test on gains, not a cutoff on the current win probability.

Step 3 matters because the first player can settle a category. If they nearly win assists, later adds shouldn't chase assists. Twelve is a limit on work, and [the planner test](#does-the-planner-find-the-best-plan) measures what it costs.

### More adds never lower a value

Let `R_k(p)` be the best score found with player `p` first and at most `k` adds. Each search keeps the best plans from smaller budgets. A player's score can be negative, but the add line also considers leaving the spot empty for zero. For each budget, `gainsByAdds` reports the best gain and the improvement over the previous budget.

```math
B_0 = 0, \qquad B_k = \max(0, \max_p R_k(p)), \qquad
\text{value of add } k = B_k - B_{k-1}
```

The first player can change as the budget grows. The planner checks every feasible budget because a flat step can precede a gain. `plannedAdds` counts acquisitions in the winning plan. Keeping a player through a break in their schedule costs no extra add.

### Equal values

Values are rounded to 9 decimals, and the same number is equal. Fewer adds win, then the lowest player id. The same inputs always give the same order. Players with equal values show the same rank.

### Example: a flat step, then a gain

Three open nights. Each game that counts is worth 0.10, with values simply added to keep it short.

| | Mon | Tue | Wed |
| --- | --- | --- | --- |
| Player A | 0.10 | | 0.10 |
| Player B | | 0.10 | |
| Player C | | | 0.10 |

- 1 add: A for all three nights, 0.20.
- 2 adds: still 0.20. Putting B in on Tuesday costs A's Wednesday. The plan uses 1 add.
- 3 adds: A, then B, then C, 0.30.

So the search can't stop when one more add brings nothing. On screen every step shows, and only a flat **end** is folded into one. This happened in 38 of 5,441 test mornings.

### Example: how one player's numbers add up

The three categories above, with a player whose own nights add 6 assists, 1 three and 1 steal, and later adds worth 1, 4 and 1:

| | Now | After their own nights | With later adds | Own | Later | Total |
| --- | --- | --- | --- | --- | --- | --- |
| AST | 57.9% | 72.6% | 74.8% | +0.146 | +0.022 | +0.168 |
| 3PM | 34.5% | 38.2% | 54.0% | +0.038 | +0.158 | +0.195 |
| STL | 93.3% | 95.2% | 96.7% | +0.019 | +0.014 | +0.033 |
| **Sum** | | | | **+0.203** | **+0.194** | **+0.397** |

- **Own** is `S` after the named player's run. **Total** is `S` for the whole plan and sets the order. **Later** is the difference. They add up exactly before rounding, so a rounded column can look 0.001 off.
- **Later** isn't the value of one more add. The step from 1 to 2 adds compares the best plan in the list at each cap, and those may start with different players.

### Example: planned and made adds

A team has 4 adds left and 2 open nights, so the cap is 2 and the plan uses 2. The next morning a starter is ruled out and a third night opens. The list is worked out again and a third add is now worth making. Two adds were planned on the first morning and three were made, and both are right: each morning's plan stayed within that morning's open nights, and the total stayed within 4. Keep the two counts apart in tests and reports.

## On the screen and in the report

| What is shown | What it is |
| --- | --- |
| Line above the list, "1 add +0.36 · 2 adds +0.44" | The best total for each number of adds, `B_k`. It opens to what each add brings. Only a flat end is folded |
| Adds left | The tighter of the week's and the season's limits, for both teams |
| WINS, and OWN under it in gray | `S` for the whole plan, which sets the order, and the player's own part |
| Chance now, under the headings | `p` for each category before any add. A punt shows a dash |
| Filled and outlined days | Nights the plan counts for this player, and nights that fit but aren't used |
| A player's detail | Start or wait, adds used, and each unpunted category's chance now, after their own nights and with later adds |
| With no adds left | What one add would do, worded as "If you had one add" |
| No order | One sentence with the reason. Rest of season still works |

Nothing on the page picks a number of adds, and a note says that wins leave out what dropping someone costs. `get_daily_report` returns the same numbers with more decimals.

## Evidence

Three different questions were tested. A good answer to one isn't evidence for another.

| Question | Test | Size |
| --- | --- | --- |
| Are the chances honest? | [Forecast](#does-the-forecast-hold-up) | 45,486 category predictions, 631 pairs of teams |
| Is a better player listed first? | [Order](#does-the-order-find-better-players): holding one player, then streaming | 10,630 and 5,441 cases |
| Does the quick search find the best plan? | [Planner](#does-the-planner-find-the-best-plan) | 2,256 cases, and 300 with 5 to 14 adds |

**Which inputs each test used.** The research covered weeks 2 to 9 of 2026-27 in one private 14-team, nine-category league. Rosters were reconstructed from the draft and transactions. Historical lineups, waiver status and injury tags were incomplete.

- **Forecast comparison.** The main comparison fitted past starting lineups to final weekly totals. Of 110 team-weeks with totals, 83 matched exactly, 21 were within 3 counting stats and 6 were excluded. Using the final totals to infer earlier scores can introduce look-ahead bias.
- **Corrected hold and streaming tests.** These retained the six team-weeks and reconstructed scores day by day. For past games, the rule chose up to ten rostered players who appeared, ranked by earlier per-game averages of `PTS + 1.2 REB + 1.5 AST + 3 STL + 3 BLK`. For remaining games the rule ranked healthy scheduled players by the same measure. The historical schedule came from games actually played, so a later postponement can affect this reconstruction.
- **Eligibility.** The replay used the prior day's rosters. It required four games played and fewer than two consecutive missed games for a pickup. The three-game absence rule applied to rostered players. Production uses current Yahoo designations, lineup positions, game times and waiver dates.

**Every pair or real opponents.** Most results compare every pair of teams in a week, as all-play does, because there are far more of them. Real opponents are reported apart.

### Does the forecast hold up?

Log loss punishes confident wrong calls. Lower is better, and always saying 50% scores 0.693. "Said 94%" is how often calls of 90% to 97% came true; they averaged 94%. All 12 versions:

| Version | Log loss | Said 94%, won |
| --- | --- | --- |
| Lower play rates after 1 or 2 missed games, half season and half 30-day average | 0.3814 | 93% |
| Lower play rates after 1 or 2 missed games, season average | 0.3817 | 93% |
| Lower play rates after 1 or 2 missed games, 30-day average | 0.3829 | 93% |
| **Chosen: season average, one set of play rates, swing from the players left** | **0.3862** | **92%** |
| Swing from the players left, without missed games | 0.3955 | 89% |
| Play rates, with a fixed weekly team swing | 0.3968 | 89% |
| Swing from this league's own past misses, other weeks only | 0.3989 | 90% |
| Half season and half 30-day average, team swing | 0.3997 | 89% |
| First proposal: season average, team swing | 0.4004 | 89% |
| 30-day average, team swing | 0.4013 | 89% |
| Swing from one-game luck only | 0.4092 | 86% |
| Injured players counted as playing | 0.4588 | 87% |

- **Leaving injured players out** is the largest single gain.
- **The chosen version isn't the lowest.** The three above it need a second set of play rates and each player's missed games. That is close to predicting one player's availability, for a gain of about 0.005. It was left out.
- **Season or 30-day average:** over weeks 6 to 9, where they differ, the 30-day average missed by 1% to 10% more in eight categories and 2% less in rebounds.
- Against the first proposal, the chosen version won 7 of 8 weeks: a gain of 0.013, with a 95% range of 0.006 to 0.024 from resampling weeks.

Calibration of the chosen version, from the favorite's side:

| Said, average | 55% | 65% | 75% | 85% | 94% | 98.7% | 99.8% |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Won | 54% | 63% | 72% | 82% | 92% | 98.6% | 100.0% |

The typical miss grows with games left to a power of 0.50 to 0.61, depending on the category; pure game luck would give 0.5.

A second check used made-up teams of real players. The constants were measured on 2025-26 and 2026-27 was never used for them. There the chosen swing's 94% calls came true 94% of the time in both seasons.

### Does the order find better players?

"Added" is the category wins the spot really added, from box scores. FG% and TO are punted here. "Previous order" is the app's list before FAN-252: equal weights over the categories still in play.

**Holding one player to the end of the week.** This test came first and only compares single players:

| First player | Cases | Previous order | Weighted | Direct `S` | Direct, swing updated |
| --- | --- | --- | --- | --- | --- |
| Every pair | 10,630 | 0.255 | 0.271 | 0.272 | 0.271 |
| Real opponents | 830 | 0.217 | 0.254 | 0.260 | 0.264 |

- Weighted beat the previous order by 6% over every pair and 17% against real opponents. For real opponents the range depends on the method: +0.005 to +0.059 from resampling weeks, −0.003 to +0.067 from a t interval.
- Scoring directly with `S` picked a different first player 16% of the time and wasn't clearly better. It was chosen because the order and the number shown are then the same thing.
- In hindsight the best first player would have added 0.75, so most of a pickup's result is luck.

**Streaming one spot.** Each list names a first player. A plan may wait until that player's first usable game. Each morning before the first add, the replay checks the named player's run again. If that player is no longer eligible or has no usable night, it chooses a replacement from that morning's plans. Once a player is held, every method uses the same daily rule. It updates the matchup with the spot's accumulated stats and uses current weights to compare keeping that player against switching tonight. An add still counts if the player misses the game.

The methods differ in how they choose the first player. **Weighted** multiplies the initial weighted game value by eligible games. **Short window** scores the first `ceil(days left ÷ adds left)` nights. **Streaming order** scores the whole plan. The fixed-weight planner in the [search comparison](#does-the-planner-find-the-best-plan) also scores whole plans, but skips the second search with updated weights.

| Cap | Previous order | Weighted | Short window | **Streaming order** | Gain over previous, 95% range | Weeks better |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 0.255 | 0.267 | 0.266 | **0.266** | +0.011 (−0.006 to +0.040) | 7 of 8 |
| 2 | 0.313 | 0.319 | 0.345 | **0.360** | +0.047 (+0.018 to +0.078) | 8 of 8 |
| 3 | 0.371 | 0.368 | 0.398 | **0.398** | +0.026 (+0.012 to +0.039) | 8 of 8 |
| 4 | 0.395 | 0.393 | 0.424 | **0.427** | +0.032 (+0.016 to +0.049) | 7 of 8 |

Every pair, 5,441 mornings (every other morning, to save time). The gains are averages of weeks, so they can differ slightly from the difference of the columns. Ranges are t intervals over 8 weekly averages.

- The gain is clear with 2, 3 and 4 adds, and not with 1.
- It comes with 3 or more days left. With 1 or 2 days left every range includes zero.
- **Real opponents, all 844 mornings:** 0.256, 0.336, 0.380 and 0.404 for caps 1 to 4. With 2 adds the gain is +0.069 (+0.024 to +0.117). The other ranges include zero. 428 of these mornings are also in the large test, so the two aren't separate evidence.
- One team's own matchups, about 60 mornings, are far too few to judge.
- The number shown runs high: with 2 adds it averaged 0.393 and the spot really added 0.360.
- All 21,764 plans stayed within that morning's open nights. In 222 of them more adds were later made than the first morning had open nights, because lineups changed.

The short window performed similarly with three or four adds and worse with two. The full planner also gives an estimate for each budget. A separate reconstruction using different lineup and eligibility rules produced lower average gains. The size of the estimated gain is sensitive to those assumptions even when the ranking rule stays fixed.

### Does the planner find the best plan?

Compared with an exact search over every order of pickups, on 2,256 cases against real opponents. The exact search was too big to finish in 32 (4 adds, no punts, long matchups), which leaves 2,224. With 1 add every method is exact.

| Cap | Cases | Same first player: weights fixed once | **Chosen** | Average and worst loss: fixed once | **Chosen** |
| --- | --- | --- | --- | --- | --- |
| 2 | 564 | 96% | **97%** | 0.0017, 0.053 | **0.0005, 0.019** |
| 3 | 564 | 97% | **99%** | 0.0031, 0.078 | **0.0009, 0.056** |
| 4 | 532 | 97% | **98%** | 0.0037, 0.092 | **0.0010, 0.050** |

- Without scoring shorter plans, one more add lowered some player's value in 64 of 1,660 comparisons, by up to 0.05. With it, none.
- Recomputing weights makes the number more accurate. It didn't find noticeably better players in the streaming test (0.359 against 0.360 with 2 adds).

**Five or more adds** is thinner evidence. Unfinished searches are counted here and never called a match:

| Cap | Cases | Exact search finished | Same first player, of those | Average and worst loss, of those | Average and longest time |
| --- | --- | --- | --- | --- | --- |
| 5 | 134 | 85 | 100% | 0.003, 0.048 | 0.05 s, 0.16 s |
| 6 | 81 | 20 | 95% | 0.004, 0.037 | 0.08 s, 0.22 s |
| 7 | 48 | 8 | 100% | 0.007, 0.038 | 0.12 s, 0.23 s |
| 10 | 22 | 0 | unknown | unknown | 0.31 s, 0.51 s |
| 14 | 15 | 0 | unknown | unknown | 0.52 s, 1.02 s |

Over all 300, a search that improves a plan one pickup at a time changed the first player in under 2% and gained at most 0.05. That search isn't exact. Times are from the Python test code.

### How closely does the app match the replay?

With the same inputs on 868 mornings, the gap, swing, chance and wins added agreed within `3e-15`. Projected finals agreed within 0.002, consistent with rounding in the inputs.

With immediate returns, the app and replay agreed within `1e-6` on 35,824 player plans from 256 mornings with one to ten adds. On all 844 real-opponent mornings at caps 1 to 4, with FG% and TO punted, they chose the same first player every time. Of 468,540 player plans, 6 differed by more than `1e-6`. The app's was better each time, by at most 0.015, because [near-ties](#repeating-the-tests) can settle either way. A continuous hold can appear as two runs in the replay. The app counts it as one acquisition.

With a one-day waiver, the app was compared with every legal plan for pools of 8 to 12 players. Loss is the difference in projected category wins from the best legal plan.

| Cap | Mornings | Same first player | Average and worst loss per player |
| --- | --- | --- | --- |
| 2 | 68 | 100% | 0.0002, 0.017 |
| 3 | 46 | 96% | 0.0006, 0.025 |
| 4 | 25 | 100% | 0.0009, 0.025 |

A second check covered 56 mornings with one to six adds. Values matched the replay, and the first pick matched the exact search on all 43 mornings compared. The largest loss was 0.009 category wins.

The app's code took about 40 ms with 4 adds and 160 players, and about half a second with 14 adds, two weeks and 170 made-up players.

### Rest of season

On six past weeks with made-up players, equal weights found 89.1% of the best possible top five. Weights toward categories near 50% found 90.5%, and weights toward the team's strengths 81.7%. The first two results were close. Equal weights were chosen so a player's long-term rank stays independent of this week's opponent.

### Results that were replaced

The following corrections explain differences from earlier results.

| Replaced | Why | Use instead |
| --- | --- | --- |
| Streaming gains of 17% with 2 adds and 7% with 4 (0.312 → 0.368, 0.401 → 0.429) | The test could add a different player from the one the list named | 15% and 8% (0.313 → 0.360, 0.395 → 0.427) |
| A hold test of 9,689 cases, 0.260 → 0.277 | Past starters were chosen with help from weekly totals, which weren't known yet | The 10,630 cases above, which choose them from earlier games only |
| First mockup's weights | An injured opponent was subtracted twice | Projecting player by player |
| Closeness as `4p(1 − p)` | Close to the right shape, but not the slope of the chance | `exp(−½ (g/s)²)` |
| An unreadable limit counted as 1 add | A guess shown as a fact | No order, with the reason |

The 17% in the hold test against real opponents is a different result, and still stands.

### Known limits

- **Eight weeks of one league.** Days of one matchup overlap: misses on neighboring days correlate at 0.76 to 0.95, and the first and last day at 0.35. Pairs share teams. That's why ranges come from weeks, and the thousands of rows aren't thousands of separate tests.
- **Too sure early in the week.** With 7 days left the swing would need to be about 30% wider, and with 1 to 4 days left 5% to 10%.
- **Reconstructed inputs.** The [historical tests](#evidence) simplify lineup eligibility and use missed games as a proxy for injury status. A later addition may become unavailable before the plan reaches it.
- **Forecast assumptions.** The model omits role changes, opponent strength, return dates and correlations between players.

For weeks 10 to 14, keep the ranking method fixed. Report how often the favored side wins at each predicted probability and how projected gains compare with realized gains against actual opponents. This follow-up can run after release.

## Repeating the tests

The replay, its inputs, the workbook with every run and the scripts are kept in the project's private files (`fan-247/report`), not here. They are built from a private league's Yahoo data. **Never commit them, or anything cut from them**; the owner can grant access.

With access, in `fan-247/report/replay` with Python 3, numpy and scipy:

```text
python3 replay.py --out cases.csv          # every pair of teams, about 4 minutes
python3 replay.py --out real.csv --real    # real opponents only, under a minute
```

Add `--no-punts`, `--weeks 2,3` or `--adds 1,2` to change the run. Rerun on 2027-01-01, `first stream` printed:

| Run | Rows | 1 add | 2 adds | 3 adds | 4 adds |
| --- | --- | --- | --- | --- | --- |
| Every pair | 119,702 | 0.266 | 0.360 | 0.398 | 0.427 |
| `--real` | 18,568 | 0.256 | 0.336 | 0.380 | 0.404 |

Match rows by week, morning, team, opponent, cap and method. Check the first name against the pickup when the run starts. If they differ, check availability and open nights that morning. Compare planned adds with the openings at the time of planning and actual adds with the openings that materialized.

With Python 3.13, numpy 2.5.3 and scipy 1.18.1 on Linux, every row of both runs matched the archived results. A rerun on another computer matched the averages to three decimals but not every row. Rounding explains differences of this kind: when two plans are nearly tied during the search, the last digit decides which one is kept. Telling the math library to use an older processor's code (`OPENBLAS_CORETYPE=Prescott`) changed the planned adds and projected gain in 2 of 3,376 real-opponent rows, and no first player. Those two rows then equal the app's result. Compare averages and first players across computers, not every digit. Keep row-level comparisons private.

To isolate the planner, give both implementations the same projected finals, remaining games, eligible nights and player pool. Allow immediate returns for this comparison only. The replay starts with completed projections, so this check cannot validate the projection step. When rebuilding inputs independently, compare common mornings first and check roster cutoffs, starter selection, missing games and waiver rules before attributing differences to scoring.

**Without private inputs**, run the synthetic examples and domain checks from the repository root after normal setup:

```sh
npx --no-install vitest run tests/shared/domain/{available-players-math,add-allowance,game-luck,week-projection,win-forecast,win-additions,stream-nights,stream-search,streaming-order}.test.ts
```

Use the repository’s Bash or Zsh environment for brace expansion. The examples on this page are enough to check each step: the variance example, the three-category chances and weights, 86 of 110, the flat step and the own, later and total table. Small made-up cases can also be compared with trying every plan. To rebuild the full test for another league, you need, for each past morning, both teams' score so far, each rostered player's average, games played and games left, each available player's averages and schedule, the open nights, and afterwards the box scores.

## Later: what an add costs the rest of the season

**None of this is in the app.** Today's plan treats an add as free up to the cap. With a season limit, an add used now can't be used later. If `b` adds are left before week `t`, `c` is the weekly limit and `R_t(k)` is the best value of using at most `k` this week:

```math
J_t(b) = \max_{0 \le k \le \min(b,\,c)} \Big\{ E[R_t(k)] + E\big[J_{t+1}(b-k)\big] \Big\}, \qquad J_{T+1}(b) = 0
```

The season price of the next add, its shadow price, is

```math
\lambda_t(b) = E\big[J_{t+1}(b)\big] - E\big[J_{t+1}(b-1)\big] \ \ge 0
```

- With **unlimited** season adds `J` doesn't depend on `b`, so `λ = 0` and today's plan is already right. It is also 0 when more adds are left than could ever be used.
- "Add while the next one is worth more than `λ`" works only if each add is worth no more than the one before. A flat step followed by a gain breaks that, so totals for each `k` have to be compared.
- It needs a forecast of future weeks' `R_t`, which doesn't exist. An early estimate would be a guess shown as a fact.

## Where the code is

| Part | Issue | Code and tests |
| --- | --- | --- |
| Rest of season score, spreads, strength from an empty slot | FAN-225 | [`pickup-ranking.ts`](../../shared/domain/pickup-ranking.ts), [its tests](../../tests/shared/domain/pickup-ranking.test.ts) |
| Who is listed, season averages shown | FAN-248 | [`report-actions-pickups.ts`](../../server/mcp/tools/report-actions-pickups.ts), [`AvailablePlayersTable.tsx`](../../client/src/features/report/AvailablePlayersTable.tsx), [list tests](../../tests/backend/unit/mcp/report-actions.test.ts), [screen tests](../../tests/frontend/features/report/report-screen.test.tsx) |
| Add limits | FAN-249 | [`add-allowance.ts`](../../shared/domain/add-allowance.ts), [reading them from Yahoo](../../server/fantasy/league-rules.ts), [allowance tests](../../tests/shared/domain/add-allowance.test.ts), [reading tests](../../tests/backend/unit/fantasy/league-rules.test.ts) |
| Projected finals, play rates, live games | FAN-250 | [`week-projection.ts`](../../shared/domain/week-projection.ts), [tests](../../tests/shared/domain/week-projection.test.ts) |
| Swing, chance, weight | FAN-250 | [`win-forecast.ts`](../../shared/domain/win-forecast.ts), [`game-luck.ts`](../../shared/domain/game-luck.ts), [`normal-curve.ts`](../../shared/domain/normal-curve.ts), [forecast tests](../../tests/shared/domain/win-forecast.test.ts), [luck tests](../../tests/shared/domain/game-luck.test.ts) |
| `S`, the 90% play rate, value of one game | FAN-250 | [`win-additions.ts`](../../shared/domain/win-additions.ts), [tests](../../tests/shared/domain/win-additions.test.ts) |
| Nights, runs, search and the result | FAN-251 | [`stream-nights.ts`](../../shared/domain/stream-nights.ts), [`stream-runs.ts`](../../shared/domain/stream-runs.ts), [`stream-search.ts`](../../shared/domain/stream-search.ts), [`streaming-order.ts`](../../shared/domain/streaming-order.ts), [search tests](../../tests/shared/domain/stream-search.test.ts), [result tests](../../tests/shared/domain/streaming-order.test.ts) |
| Screen and agent report | FAN-252 | [`report-actions-streaming.ts`](../../server/mcp/tools/report-actions-streaming.ts), [`AddsSummary.tsx`](../../client/src/features/report/AddsSummary.tsx), [`PickupDetails.tsx`](../../client/src/features/report/PickupDetails.tsx), [`streaming-text.ts`](../../client/src/features/report/streaming-text.ts), [report tests](../../tests/backend/unit/mcp/report-actions.test.ts), [wording tests](../../tests/frontend/features/report/streaming-text.test.ts) |
| One league from Yahoo's data to the screen and the agent | FAN-253 | [trace test](../../tests/frontend/features/report/available-players-trace.test.tsx): who is listed, chances worked out again from this page's formulas, the order, the player details and the agent report |

The report tests check that the changes in category chances sum to the displayed gain for both the opening run and the whole plan.

The [worked-example tests](../../tests/shared/domain/available-players-math.test.ts) check variance, chances and weights, free-throw volume, the flat step and the split between the first player and later adds.

Update formulas, constants and their examples in the same pull request as the implementation.
