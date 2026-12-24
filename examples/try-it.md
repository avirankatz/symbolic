# Six experiments with Symbolic

Copy one box per message. The quoted replies below each box are separate turns.
Use a fresh chat for each experiment if you want the same initial conditions.
**New chat** clears the current conversation. All the prices, actions and
people in these examples are fictional.

## 1. Make a formally valid recommendation fail

```text
Choose: A, B, C, D
Maximize speed: 0, 9, 2, 7
Maximize quality: 7, 6, 0, 5
```

The first question compares nine extra units of speed with one of quality.
Select **Second**, then ask `Why?`. Under constant marginal values, A is
optimal. Now select **Compare whole options** and **Second** again. This time
you prefer B over A, and B dominates the other two options.

How could both answers be sincere? Suppose the value of speed s and quality q
is `s/(1+s) + 9q/(1+q)`. Starting from zero, the first unit of quality is
worth 4.5, more than the 0.9 from nine units of speed. But when you already
have six units of quality, the seventh adds only about 0.16. So B beats A.
You can check the two utilities in chat.

```text
9*7/8
```

```text
9/10 + 9*6/7
```

This is the first two-measure failure in the diminishing-returns experiment
with seed 12452. The columns were shifted to start at zero.

## 2. Teach a preference and use it on new options

```text
Choose: Train, Bus, Taxi
Minimize dollars: 8, 3, 13
Minimize minutes: 30, 55, 20
Profile: commute
```

Select **First**, **Second**, then **Keep tradeoffs**. Inspect the two entries
in **Memory**. Try the same units with a different range and column order.

```text
Choose: Express, Local
Minimize minutes: 11, 50
Minimize dollars: 9, 2
Profile: commute
```

Express is a top choice under the saved linear constraints. Change the
profile to `vacation` and try again. The assessment starts fresh.

## 3. Find missing evidence before choosing

```text
Rail can board. If X has a ticket then X is eligible. If X is eligible then X can board.
```

```text
Choose: Rail, Ferry
Minimize costs: 6, 4
Require: can board
Require: costs <= my budget
```

Say `Yes` about the ticket, then `5` for the budget. Only Ferry qualifies.
Ask `Can Ferry board?` in ordinary chat. The comparison never taught the
ticket or budget as a permanent fact.

## 4. Learn a candidate rule, then try to disprove it

```text
Discover: X can enter
Ada is a pilot. Ada has a badge. Ada can enter.
Bea is a pilot. Bea has a badge. Bea can enter.
Cal is not a pilot. Cal does not have a badge. Cal cannot enter.
Cy is a pilot. Cy does not have a badge.
```

```text
Predict: Ren is a pilot. If X can enter then X is welcome. Is Ren welcome?
```

Three patterns fit the observations. Only one proves that Ren is welcome.
Two leave the outcome unknown. Send `Test: no` twice to simulate answers
that leave only the conjunction. Then ask again with more information.

```text
Predict: Ren is a pilot. Ren has a badge. If X can enter then X is welcome. Is Ren welcome?
```

The last candidate supports the conclusion. Ask `Is Ren welcome?` outside
the experiment and the answer is unknown.

## 5. Make a plan under changing facts

```text
Plan: Rover is at Harbor.
Start: Rover is at Depot. Depot links Park. Park links Harbor.
Ride (2): Rover is at X and X links Y -> Rover is not at X and Rover is at Y.
Taxi (7): Rover is at Depot -> Rover is not at Depot and Rover is at Harbor.
```

Inspect the two applications of the same action. Change `Park links Harbor`
to `Park links Hill` and run the plan again. The cheapest supported cost
rises from four to seven.

## 6. Cross-examine the world estimates

```text
Learn world facts v1
```

```text
Rank all by French share
```

```text
Compare Canada and France by French share
```

Only 49 of the 231 imported territories have a French share in this subset.
The difference between Canada and France is 68 percentage points in these
historical estimates. Search for Canada in **Memory**, inspect the source and
remove the French share. Repeat the comparison. Missing data stays unknown.
