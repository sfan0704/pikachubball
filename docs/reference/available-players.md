# Available players: how to value a streaming spot

[FAN-247](https://linear.app/shihhao-fan/issue/FAN-247) asks which available player to add first. A manager might keep a player for Friday and use the same spot again on Saturday. The weekly list values that whole sequence. The season list measures what one player contributes per game.

**Implementation status.** The [target state](../target-state.md) describes the existing pickup ranking. At commit `79c88973`, [pickup-ranking.ts](../../shared/domain/pickup-ranking.ts) scores holds and streams, and [report-actions-pickups.ts](../../server/mcp/tools/report-actions-pickups.ts) builds the lists. The streaming planner below is the design for [FAN-251](https://linear.app/shihhao-fan/issue/FAN-251). The results in this note come from research runs. They do not certify application behavior.

## Decide what counts as a gain

Use one open roster spot and the manager's unpunted categories. For a category, expected credit is the probability of winning plus half the probability of tying. For plan P, define

```text
credit(c) = Pr(win c) + 0.5 × Pr(tie c)
G(P)      = sum over active c of [credit(c after P) − credit(c now)]
```

Here “now” means the projected final result without the pickup. Keep existing starts and the opponent fixed. The number excludes games lost by dropping someone. A gain of 0.32 means 0.32 additional expected category wins. It does not mean a 32 percentage point increase in the probability of winning the matchup. Expectations add even when categories are correlated. A matchup victory probability would require the joint distribution and league tiebreak rules.

### Rest of season

Use the rostered pool and season totals per game. For each category let x be the player's effect, m its rostered mean and r its rostered population standard deviation. Orient effects so that higher helps, including negating turnovers. A percentage effect is makes minus the pooled rostered rate times attempts, per game. This rewards volume at a favorable rate. Average (x − m) / r across unpunted categories with equal weights. Exclude season-ending absences in both lists. Do not manufacture zeroes for missing stats or divide by a zero spread.

The earlier six-week synthetic hold experiment recovered 89.1% of the best top-five value with equal weights, 90.5% with weights toward close categories and 81.7% with weights toward strengths. That small synthetic comparison did not justify tailoring a long-term ranking to the current matchup.

## Project the matchup

Freeze the cutoff, score, lineup, schedule, locks, status and settings. For each team and counting category:

```text
final = score at cutoff + sum over starters of (remaining games × play rate × season mean)
gap   = our final − their final     (reverse the sign for turnovers)
```

Use only the unplayed share of live games. A starter marked OUT contributes no future production while that status holds. Do not subtract production already recorded. Refresh both sides when the status changes. Avoid individual rest or injury forecasts.

For shooting percentages, project makes and attempts independently on each side. If totals are M / A and the pickup contributes m / a, use (M + m) / (A + a). With positive denominators the change is (m − a × M / A) / (A + a). At 80/100, adding 6/10 produces 86/110, or 78.18%, a drop of 1.82 percentage points. Zero new attempts leave an existing rate unchanged. A zero total denominator has no defined rate. Do not substitute a shooting percentage of zero.

### Measured inputs and uncertainty

The FAN-247 Inputs worksheet fits one-game variance as a × mean^b using 2025–26 games. For shooting use attempts as the input and express the resulting makes uncertainty on the team-rate scale. The spread column is the example league's player scale, not a universal constant.

| Category |    a |    b | Per-game player spread |
| -------- | ---: | ---: | ---------------------: |
| 3PM      | 1.22 | 0.98 |                  0.982 |
| PTS      | 4.87 | 0.86 |                  6.162 |
| REB      | 1.59 | 0.97 |                  2.372 |
| AST      | 1.35 |    1 |                  2.004 |
| ST       | 1.09 | 0.93 |                  0.395 |
| BLK      | 1.16 | 1.05 |                  0.496 |
| TO       | 1.09 | 0.94 |                  0.832 |
| FG%      | 0.26 | 0.95 |             0.69 makes |
| FT%      |  0.2 | 0.94 |            0.336 makes |

Regulars averaging at least 18 minutes who played the previous game appeared in 91%, 89%, 88% and 87% of remaining games at horizons of one through four games. Apply the measured starter rate once. The candidate search uses a separate flat 90% assumption. Do not multiply the two together. The reported table does not establish an extrapolation beyond four remaining games per starter.

Swing s is the standard deviation of the projected gap, in category units. Add variance contributions from the remaining players on both teams before taking the square root. There are three sources:

- **Game variation.** For one appearance with mean μ and variance v, the expected conditional variance for a scheduled game is qv when appearance probability is q.
- **Missed games.** The conditional mean changes between zero and μ, adding q(1 − q)μ². For q = 0.9, μ = 10 and v = 4, total one-game variance is 3.6 + 9 = 12.6. For several games, the corresponding term is μ² times the variance of the appearance count. Independent appearances are a simplifying assumption.
- **Uncertain average.** An estimated mean affects every remaining appearance. Conditional on n appearances, uncertainty u² in the mean contributes n²u². Treating this as n independent estimates understates shared error. For independent games a sample mean based on h games has variance v/h.

These identities explain the components. The published aggregate tables do not identify the exact finite-sample estimator, appearance dependence or live-game variance scaling. Confirm those details against the authorized replay and [FAN-250](https://linear.app/shihhao-fan/issue/FAN-250) before declaring numerical parity.

### From probability to weights

For positive swing use the continuous approximation Φ(g/s), where Φ is the standard normal CDF. Its slope with respect to a favorable gap g is exp(−0.5 × (g/s)²) / (s × sqrt(2π)). Multiplying by one player spread r and dropping the common constant gives the search weight:

```text
w = exp(−0.5 × (g/s)²) × r / s
one-game value = sum(w × z) / sum(w)
```

For streaming, z is the oriented per-game contribution above an empty slot divided by r. A below-average scorer can still help an empty slot. Convert shooting spreads in makes to rate units using projected attempts. Punts get zero weight. If all usable weights vanish, explain the absence of a meaningful order. At zero swing compare outcomes directly. A continuous approximation has no separate tie mass. Never add a second half-tie adjustment to an estimate that already includes tie credit.

Worked check from December 31: g = 3.1 assists, s = 16.3 and r = 2.004 give Φ(g/s) ≈ 0.5754, closeness ≈ 0.9821 and w ≈ 0.1207. With total weight about 0.420, assists carry about 29%. This is a share of the search score, not the chance of winning assists.

## Search legal sequences

[League rules](../../server/fantasy/league-rules.ts) feed the [domain types](../../shared/domain/league-rules.ts) and [agent response](../../server/mcp/tools/get-league-rules.ts). [FAN-249](https://linear.app/shihhao-fan/issue/FAN-249) normalizes each limit independently. A verified unlimited term drops out. For a finite term, remaining = max(0, limit − used). Cap the search by the smallest remaining allowance and the number of distinct eligible nights. A 14-day matchup sharing one allowance has no mid-period reset.

On a valid settings response the research observed an omitted season field in 15 of 16 leagues. No verified weekly-unlimited example was available. Treat an unreadable weekly setting as a retrieval failure and withhold the weekly order. Never assume one add. An exhausted balance allows only a clearly labeled hypothetical preview. Keep the season list independent.

1. A stint starts when an acquisition can take effect. Respect same-day rules, waiver clearance, tip-off and position fit. Require at least one eligible game per stint. Allow waiting. Never displace a starter or use the same night twice.
2. For fixed weights let D(t,k) be the best additive score starting on night t with at most k adds. Stopping, waiting and a legal stint ending on night e are the alternatives.

   ```text
   D(t,0) = D(after last night,k) = 0
   D(t,k) = max(0, D(t+1,k), max over legal stints [
       0.90 × one-game value × games in stint + D(e+1,k−1)
   ])
   ```

3. For each candidate, constrain the first acquisition to that player. Try all feasible budgets. Keep the first player's actual start night. For the top 12 first players also recompute weights after each simulated stint. A changed gap changes the slope. The fixed-weight table alone cannot encode that path dependence.
4. Score the proposed plans and their prefixes directly using G, recalculating gaps and shooting rates while holding baseline swing fixed. Retain the higher direct value. This corrects for diminishing returns among the plans searched. It cannot guarantee a global optimum. Break ties by fewer adds, then lowest player ID.
5. Keep the previous budget's winner at every step, for each candidate and for the overall list. Include no action at the overall level. Use unrounded values. Sort by the same direct gain shown in detail. Later players are assumed available until refresh and are not named.

Opening contribution is G(first stint). Later contribution is G(full plan) − G(first stint). A first stint worth +0.22 followed by a full plan worth +0.43 therefore contributes +0.21 later. Evaluate the full sequence together instead of adding independent player forecasts. [FAN-252](https://linear.app/shihhao-fan/issue/FAN-252) uses the same result for the screen and agent.

**Budget examples.** Exact-count gains [0, 0.30, 0.28] yield best attainable values [0, 0.30, 0.30]. One add wins the tie. A different curve [0.3684, 0.5144, 0.5144, 0.6220] gains 0.1076 at four despite a flat third step. Only a flat tail may fold. The read-only curve explains the optimizer's choice. The manual selector was withdrawn.

**Replanning example.** With three open nights this morning, a plan might use two of four allowed adds. If a later lineup change opens a fourth night, daily replanning can eventually consume four. Compare the morning plan with morning capacity and the eventual consumption with realized capacity. Do not charge an acquisition until it is made.

## Evidence and limits

Source: FAN-247 research workbook, revised after review four, weeks 2–9 of 2026–27. Preserve the sheet names below when comparing runs. The league had nine categories. The streaming comparison excluded FG% and turnovers. The example four-add allowance is not a product constant.

### Probability forecasts

Versions compares 45,486 predictions over 631 team pairs. Log loss is the average of −[y log p + (1 − y) log(1 − p)] with tie outcome y = 0.5. Lower is better. A constant 50% scores about 0.693.

| Model                                                    |   Loss |
| -------------------------------------------------------- | -----: |
| Player swing with participation, season means (selected) | 0.3862 |
| Selected plus recent misses                              | 0.3817 |
| Recent misses and blended means                          | 0.3814 |
| Recent misses and 30-day means                           | 0.3829 |
| Player swing without missed games                        | 0.3955 |
| Team swing with participation                            | 0.3968 |
| Swing estimated from other weeks                         | 0.3989 |
| Team swing with blended means                            | 0.3997 |
| Initial team swing, season means                         | 0.4004 |
| Initial team swing, 30-day means                         | 0.4013 |
| Player game noise alone                                  | 0.4092 |
| Count absent players as active                           | 0.4588 |

The selected approach reduced loss by 0.0142 from the initial model. In the Calibration sheet, favorites averaging 94% won 92%, up from 89%. Recent misses improved loss a further 0.0045 but depend on individual history. The design deliberately avoids forecasting individual absences. In weeks 6–9, 30-day means had larger errors in eight categories. Retain season means. Early forecasts remained overconfident, especially with seven days left. No fixed correction was adopted.

### Pickup decisions

The original **Pickup cases** evaluated 9,689 holds using reconstructed starts constrained by final weekly totals. **Review cases** replaced that hindsight-sensitive step with a prior-games rule, covering 10,630 decisions. Under the two punts, across 830 actual-opponent cases, mean first-pick gains were 0.2169 current, 0.2536 weighted, 0.2602 direct with swing fixed and 0.2639 direct with swing updated. These hold experiments do not measure streaming.

The corrected **Streaming cases** replay adds the named player on the start night of the selected stint. Superseded runs could add a different player. Each first-choice method gets the same continuation procedure. The following are realized category credits added per decision, rounded to three decimals.

| Allowed adds | Previous order | Weighted first | Streaming first | Streaming gain shown, mean |
| ------------ | -------------: | -------------: | --------------: | -------------------------: |
| 1            |          0.255 |          0.267 |           0.266 |                      0.302 |
| 2            |          0.313 |          0.319 |           0.360 |                      0.393 |
| 3            |          0.371 |          0.368 |           0.398 |                      0.437 |
| 4            |          0.395 |          0.393 |           0.427 |                      0.455 |

The 5,441 all-play mornings sample every other morning per pairing, including 428 actual matchups at the team-day level. **Real opponent cases** covers every eligible morning, 844 rows including the 428. With two adds the previous order gained 0.267 versus 0.336 for streaming. Only the two-add comparison in that subset had a reported interval excluding zero. The 62 personal mornings cannot establish an individual advantage.

Repeated days and hypothetical opponents share outcomes. Compare paired gains by week and report coverage. Never sum overlapping morning gains as season wins. Distinguish ranking quality from calibration: forecast means exceeded realized means at every cap. Historical injury tags were unavailable, three consecutive missed games approximated OUT, and reconstructed lineups assumed the best ten healthy players without positions. Recheck with legal slots before interpreting the gains as production performance.

### Approximation quality

**Planner cases** compares the projected objective against exhaustive search, not against future outcomes. For each budget report completed cases, agreement on first player and regret (exact G minus planner G).

| Adds | Completed | Agreement | Mean regret | Max regret |
| ---- | --------: | --------: | ----------: | ---------: |
| 1    |       564 |      100% |           0 |          0 |
| 2    |       564 |    97.34% |     0.00046 |     0.0193 |
| 3    |       564 |    98.58% |     0.00093 |     0.0558 |
| 4    |       532 |    97.74% |     0.00096 |     0.0501 |

Fixed weights alone lost 0.00172, 0.00309 and 0.00371 on average for two through four adds. The refined search improves the approximation at low cost. Another 32 four-add exact searches timed out. In **5 or more adds cases**, only 113 of 300 exact searches completed (85 at five, 20 at six and eight at seven). None completed at ten or fourteen. Local improvement on unfinished cases is not an optimality certificate.

## Reproduce the checks

For the [existing league-rule tests](../../tests/backend/unit/fantasy/league-rules.test.ts), use the repository's pinned Node and installed dependencies from the repository root:

```sh
npx --no-install vitest run tests/backend/unit/fantasy/league-rules.test.ts
```

Those tests cover the provider boundary. For the weekly calculation use synthetic inputs above to check the gradient, shooting volume, variance, flat-step and no-action cases. Generate cap combinations for 0–14 open nights with each limit finite or unlimited. Confirm no projected plan consumes more than the cap, no night is counted twice and equal inputs give identical ordering.

The original research runner is external to this checkout. In an authorized private copy of `fan-247/report/replay`, use Python 3 with NumPy and SciPy, `replay.py` and its matching `inputs.json.gz`. Run in a clean output directory containing those two files.

```sh
python3 replay.py --out cases.csv
python3 replay.py --real --out real.csv
python3 replay.py --no-punts --out no-punts.csv
```

Compare the first two outputs with the population counts and rounded means above. The last command changes the objective and has no two-punt target. Check that the selected first player actually starts the simulated sequence. Record the runner revision, inputs version, cutoff and exclusions. Keep real records, exports and credentials out of source control, tickets and logs. [FAN-253](https://linear.app/shihhao-fan/issue/FAN-253) covers integrated validation. A replay from reconstructed history cannot recover missing live tags or exact historical lineups.

## Deferred research on season scarcity

The weekly score prices no future opportunity cost. For a finite balance B and w future matchups after the current one, let H(j) be the best projected gain with exactly j additions, with H(0) = 0 and infeasible counts excluded. A constant price λ gives net H(j) − λj. A dynamic model can use:

```text
F(B,0) = F(0,w) = 0
F(B,w) = mean over future scenarios s of max feasible j [H_s(j) + F(B−j,w−1)]
cost(j) = F(B,w) − F(B−j,w)
net today(j) = H_today(j) − cost(j)
```

The one-unit shadow price is cost(1) when B is positive. It vanishes with no future matchups or an unlimited season allowance. Charge actual use, not capacity. Estimate curves from prior scenarios available at decision time and evaluate on later matchups. Compare weekly-only, fixed-price and dynamic policies with identical starting budgets. Count each realized matchup once. Playoff elimination can change the objective. This research does not change the weekly order.
