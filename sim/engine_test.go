package sim

import (
	"math"
	"testing"
)

func TestAll220CampaignArtworksSawtoothHardcoreAndThreeStar(t *testing.T) {
	if len(CuratedArtworks) != NumChapters*LevelsPerChapter {
		t.Fatalf("expected %d curated artworks (4 campaigns x 55), got %d", NumChapters*LevelsPerChapter, len(CuratedArtworks))
	}

	var e Engine
	e.SetTimeOfDayHours(12.5)

	seenNames := make(map[string]int, len(CuratedArtworks))

	for lvlIdx, art := range CuratedArtworks {
		if prevIdx, dup := seenNames[art.Name]; dup {
			t.Fatalf("duplicate level name %q on levels %d and %d", art.Name, prevIdx, lvlIdx)
		}
		seenNames[art.Name] = lvlIdx

		tierIdx := lvlIdx % LevelsPerChapter
		subStep := tierIdx % 5 // 0..4 (.1..5)
		e.LoadCuratedLevel(lvlIdx)
		if e.ThemeIndex != art.Theme {
			t.Fatalf("level %d (%s): expected native theme %d, got %d", lvlIdx, art.Name, art.Theme, e.ThemeIndex)
		}
		if e.ChapterIndex != art.Chapter {
			t.Fatalf("level %d (%s): expected chapter %d, got %d", lvlIdx, art.Name, art.Chapter, e.ChapterIndex)
		}

		// Audit zero-overlap hoop stitch spacing and radius bounds on every single artwork!
		for i := 0; i < len(art.Stitches); i++ {
			r := math.Hypot(float64(art.Stitches[i].X), float64(art.Stitches[i].Z))
			if r > 0.865 {
				t.Fatalf("level %d (%s): stitch %d outside hoop radius r=%.3f", lvlIdx, art.Name, i, r)
			}
			for j := i + 1; j < len(art.Stitches); j++ {
				d := math.Hypot(float64(art.Stitches[i].X-art.Stitches[j].X), float64(art.Stitches[i].Z-art.Stitches[j].Z))
				if d < 0.125 {
					t.Fatalf("level %d (%s): overlapping stitches %d & %d (dist=%.3f)", lvlIdx, art.Name, i, j, d)
				}
			}
		}

		// Verify sawtooth resets on every size transition (.5 -> next .1) across Tiers 2..10 (Tier 11 L51-L55 is Hardcore Crucible!)
		if tierIdx >= 5 && tierIdx < 50 && subStep == 0 {
			prevArt := CuratedArtworks[lvlIdx-1]
			if art.Difficulty >= prevArt.Difficulty {
				t.Fatalf("level %d (%s): expected sawtooth difficulty drop vs prev capstone %d (%d -> %d)", lvlIdx, art.Name, lvlIdx-1, prevArt.Difficulty, art.Difficulty)
			}
			if e.QueueLen >= countDistinctColors(prevArt.Stitches) {
				t.Fatalf("level %d (%s): expected sawtooth color reset vs prev capstone (%d -> %d)", lvlIdx, art.Name, countDistinctColors(prevArt.Stitches), e.QueueLen)
			}
			// Option B: keep friendly Hearts on .1 from 6x5 onward, strip tricky specials!
			if art.MaxHearts < 1 || art.MaxRainbows != 0 || art.MaxHidden != 0 || art.MaxLocked != 0 {
				t.Fatalf("level %d (%s): expected Option B .1 breather specials (H>=1, R=0, ?=0, L=0), got H=%d R=%d ?=%d L=%d",
					lvlIdx, art.Name, art.MaxHearts, art.MaxRainbows, art.MaxHidden, art.MaxLocked)
			}
		}

		// Verify sculpted fun board shapes on all Square .1 levels (6x6 L11, 7x7 L21, 8x8 L36/L41/L46)!
		isSquareFun := tierIdx == 10 || tierIdx == 20 || tierIdx == 35 || tierIdx == 40 || tierIdx == 45
		if isSquareFun {
			if art.BoardShape == BoardShapeDefault {
				t.Fatalf("level %d (%s): square .1 fun level must have non-zero BoardShape", lvlIdx, art.Name)
			}
			if e.QueueLen != 3 {
				t.Fatalf("level %d (%s): square .1 fun level must have exactly 3 colors, got %d", lvlIdx, art.Name, e.QueueLen)
			}
			if art.Difficulty > 3 {
				t.Fatalf("level %d (%s): square .1 fun level must stay breezy (diff <= 3), got %d", lvlIdx, art.Name, art.Difficulty)
			}
			wantCells := boardShapeCells(art.BoardShape, art.Cols, art.Rows)
			if e.TileCount != len(wantCells) {
				t.Fatalf("level %d (%s): sculpted board tile count %d != shape cell count %d", lvlIdx, art.Name, e.TileCount, len(wantCells))
			}
			for i, wc := range wantCells {
				if e.Tiles[i].Col != wc.c || e.Tiles[i].Row != wc.r {
					t.Fatalf("level %d (%s): tile %d at (%d,%d) != sculpted shape cell (%d,%d)", lvlIdx, art.Name, i, e.Tiles[i].Col, e.Tiles[i].Row, wc.c, wc.r)
				}
			}
		}

		// Verify dedicated easy .2 Special Pearl Intro Showcases (L02 ♥, L12 🌈, L22 ?, L32 🔒)!
		switch tierIdx {
		case 1: // L02: Zero-Blocker Heart Showcase
			if !art.NoBlockers || art.MaxHearts < 2 || art.MaxRainbows != 0 || art.MaxHidden != 0 || art.MaxLocked != 0 {
				t.Fatalf("level %d (%s): L02 must be zero-blocker ♥ showcase, got noBlockers=%v H=%d R=%d ?=%d L=%d",
					lvlIdx, art.Name, art.NoBlockers, art.MaxHearts, art.MaxRainbows, art.MaxHidden, art.MaxLocked)
			}
		case 11: // L12: Easy Rainbow Showcase (3 colors, diff 1, ONLY Rainbows)
			if art.Difficulty > 1 || e.QueueLen != 3 || art.MaxRainbows < 2 || art.MaxHearts != 0 || art.MaxHidden != 0 || art.MaxLocked != 0 {
				t.Fatalf("level %d (%s): L12 must be easy 3-color 🌈-only showcase, got diff=%d colors=%d H=%d R=%d ?=%d L=%d",
					lvlIdx, art.Name, art.Difficulty, e.QueueLen, art.MaxHearts, art.MaxRainbows, art.MaxHidden, art.MaxLocked)
			}
		case 21: // L22: Easy Hidden Showcase (4 colors, diff 1, ONLY Hidden)
			if art.Difficulty > 1 || e.QueueLen != 4 || art.MaxHidden < 3 || art.MaxHearts != 0 || art.MaxRainbows != 0 || art.MaxLocked != 0 {
				t.Fatalf("level %d (%s): L22 must be easy 4-color ?-only showcase, got diff=%d colors=%d H=%d R=%d ?=%d L=%d",
					lvlIdx, art.Name, art.Difficulty, e.QueueLen, art.MaxHearts, art.MaxRainbows, art.MaxHidden, art.MaxLocked)
			}
		case 31: // L32: Easy Locked Showcase (3 colors, diff 1, ONLY Locked)
			if art.Difficulty > 1 || e.QueueLen != 3 || art.MaxLocked < 2 || art.MaxHearts != 0 || art.MaxRainbows != 0 || art.MaxHidden != 0 {
				t.Fatalf("level %d (%s): L32 must be easy 3-color 🔒-only showcase, got diff=%d colors=%d H=%d R=%d ?=%d L=%d",
					lvlIdx, art.Name, art.Difficulty, e.QueueLen, art.MaxHearts, art.MaxRainbows, art.MaxHidden, art.MaxLocked)
			}
		}

		// Verify L1-L2 zero-blocker warmups vs L3-L55 interlocking puzzles!
		blockedCount := 0
		for i := 0; i < e.TileCount; i++ {
			if !isTileUnblocked(e.Tiles[:e.TileCount], i, e.GridCols, e.GridRows) {
				blockedCount++
			}
		}
		if tierIdx < 2 {
			if !art.NoBlockers || blockedCount != 0 {
				t.Fatalf("campaign %d warm-up level %d (%s): expected NoBlockers=true and 0 blocked tiles, got NoBlockers=%v blocked=%d", art.Chapter, tierIdx+1, art.Name, art.NoBlockers, blockedCount)
			}
		} else if blockedCount == 0 {
			t.Fatalf("campaign %d level %d (%s): expected interlocking blocked tiles on non-warmup board", art.Chapter, tierIdx+1, art.Name)
		}

		hearts, rainbows, hidden, locked := 0, 0, 0, 0
		for i := 0; i < e.TileCount; i++ {
			switch e.Tiles[i].Special {
			case SpecialHeart:
				hearts++
			case SpecialRainbow:
				rainbows++
			case SpecialHidden:
				hidden++
			case SpecialLocked:
				locked++
			}
		}
		if art.MaxHearts == 0 && hearts != 0 {
			t.Fatalf("level %d (%s): unexpected hearts=%d", lvlIdx, art.Name, hearts)
		}
		if art.MaxHearts > 0 && (hearts < 1 || hearts > MaxHeartsPerLevel) {
			t.Fatalf("level %d (%s): expected 1..%d hearts, got %d", lvlIdx, art.Name, MaxHeartsPerLevel, hearts)
		}
		if (art.MaxRainbows > 0) != (rainbows > 0) {
			t.Fatalf("level %d (%s): rainbow mismatch max=%d got=%d", lvlIdx, art.Name, art.MaxRainbows, rainbows)
		}
		if (art.MaxHidden > 0) != (hidden > 0) {
			t.Fatalf("level %d (%s): hidden mismatch max=%d got=%d", lvlIdx, art.Name, art.MaxHidden, hidden)
		}
		if (art.MaxLocked > 0) != (locked > 0) {
			t.Fatalf("level %d (%s): locked mismatch max=%d got=%d", lvlIdx, art.Name, art.MaxLocked, locked)
		}

		// Level 50 Masterpiece finale (tierIdx == 49) & Tier 11 Hardcore Crucible (tierIdx 50..54)!
		if tierIdx == 49 {
			if e.TileCount != 64 || e.HoopCount != 62 || e.QueueLen != 6 || art.Difficulty != 11 {
				t.Fatalf("level %d (%s): L50 masterpiece mismatch tiles=%d hoop=%d colors=%d diff=%d",
					lvlIdx, art.Name, e.TileCount, e.HoopCount, e.QueueLen, art.Difficulty)
			}
		}
		if tierIdx >= 50 {
			blkPct := (blockedCount * 100) / e.TileCount
			if blkPct < 75 {
				t.Fatalf("hardcore level %d (%s): expected >=75%% blocked, got %d%%", lvlIdx, art.Name, blkPct)
			}
			if locked < 4 || hidden < 5 {
				t.Fatalf("hardcore level %d (%s): expected dense specials (locked>=4, hidden>=5), got L=%d ?=%d", lvlIdx, art.Name, locked, hidden)
			}
			if tierIdx >= 53 && rainbows != 0 {
				t.Fatalf("hardcore level %d (%s): L54-L55 must have 0 wildcards, got %d", lvlIdx, art.Name, rainbows)
			}
			if tierIdx == 54 {
				if e.TileCount != 64 || e.HoopCount != 64 || e.QueueLen != 6 || art.Difficulty != 16 || locked < 6 || hidden < 9 {
					t.Fatalf("level %d (%s): L55 hardcore finale mismatch tiles=%d hoop=%d colors=%d diff=%d L=%d ?=%d",
						lvlIdx, art.Name, e.TileCount, e.HoopCount, e.QueueLen, art.Difficulty, locked, hidden)
				}
			}
		}

		starLimit := ThreeStarTrayLimit(e.HoopCount)
		// Every shipped board must be 100% 3-star achievable under the score-based thresholds.
		if mode := playForThreeStars(&e, func() { e.LoadCuratedLevel(lvlIdx) }); mode < 0 {
			t.Fatalf("level %d (%s): expected guaranteed 3 stars (score=%d < Star3=%d, directPerfect=%d, trayUses=%d/%d), got %d",
				lvlIdx, art.Name, e.Score, e.Star3Threshold, e.DirectPerfectScore, e.TrayUses, starLimit, e.Stars)
		}
		if e.Phase != PhaseComplete {
			t.Fatalf("level %d (%s): expected PhaseComplete, got %d", lvlIdx, art.Name, e.Phase)
		}
		if e.TrayUses > starLimit {
			t.Fatalf("level %d (%s): expected optimal trayUses <= %d, got %d", lvlIdx, art.Name, starLimit, e.TrayUses)
		}
	}
	t.Logf("All %d campaign artworks across %d Campaigns (10-tier sawtooth + Tier 11 Hardcore Crucible) mathematically verified 100%% 3-STAR achievable!", len(CuratedArtworks), NumChapters)
}

func countDistinctColors(stitches []StitchPoint) int {
	var seen [NumColors]bool
	cnt := 0
	for _, s := range stitches {
		if !seen[s.Color] {
			seen[s.Color] = true
			cnt++
		}
	}
	return cnt
}

func TestSoloFinaleLastTwoColorsUnlockSeparatelyAndTemporarySpotlight(t *testing.T) {
	var e Engine
	// Level 2 (Jewel Heart) has exactly 4 colors: C0, C1, C2, C3
	e.LoadCuratedLevel(2)
	if e.QueueLen != 4 {
		t.Fatalf("expected 4 colors on Jewel Heart, got %d", e.QueueLen)
	}
	c0 := int(e.ColorQueue[0])
	c1 := int(e.ColorQueue[1])
	c2 := int(e.ColorQueue[2])
	c3 := int(e.ColorQueue[3])

	// At game start: C0 & C1 are active and glowing; wiggles are delayed (+0.70s) so the board breathes cleanly first!
	if e.Active[0] != c0 || e.Active[1] != c1 {
		t.Fatalf("expected initial active [%d,%d], got [%d,%d]", c0, c1, e.Active[0], e.Active[1])
	}
	if e.ColorGlowT[c0] < 0.99 || e.ColorGlowT[c1] < 0.99 || e.ColorGlowT[c2] != 0 || e.ColorGlowT[c3] != 0 {
		t.Fatalf("expected initial interior glow only on C0/C1, got %v", e.ColorGlowT)
	}
	for i := 0; i < e.TileCount; i++ {
		c := int(e.Tiles[i].Color)
		if c == c0 || c == c1 {
			if e.Tiles[i].JiggleT != 0 || e.Tiles[i].JiggleDelay < 0.60 {
				t.Fatalf("expected active start tile %d (color %d) to delay wiggle cleanly (JiggleT=%v Delay=%v)", i, c, e.Tiles[i].JiggleT, e.Tiles[i].JiggleDelay)
			}
		} else if e.Tiles[i].JiggleT != 0 || e.Tiles[i].JiggleDelay != 0 {
			t.Fatalf("locked tile %d (color %d) must NOT wiggle or queue wiggle on load", i, c)
		}
	}
	if e.Scene[63] < 0.99 {
		t.Fatalf("expected Scene[63] max glow signal == 1.0 at start, got %v", e.Scene[63])
	}

	// After 0.75s (45 ticks), the delayed load wiggle fires ONLY on active colors C0 & C1!
	for i := 0; i < 45; i++ {
		e.Step(FixedDT)
	}
	for i := 0; i < e.TileCount; i++ {
		c := int(e.Tiles[i].Color)
		if c == c0 || c == c1 {
			if e.Tiles[i].JiggleT < 0.80 {
				t.Fatalf("expected delayed load wiggle active on tile %d (color %d) at 0.75s, got JiggleT=%v", i, c, e.Tiles[i].JiggleT)
			}
		} else if e.Tiles[i].JiggleT != 0 {
			t.Fatalf("locked tile %d (color %d) must remain completely still at 0.75s", i, c)
		}
	}

	// At 1.5s (45 more ticks = 90 total), the 3.5s interior pulse MUST still be active (>= 0.50), while initial wiggle already settled!
	for i := 0; i < 45; i++ {
		e.Step(FixedDT)
	}
	if e.ColorGlowT[c0] < 0.50 || e.Scene[63] < 0.50 {
		t.Fatalf("expected 3.5s interior glow still active at 1.5s, got glow=%v scene63=%v", e.ColorGlowT[c0], e.Scene[63])
	}
	for i := 0; i < e.TileCount; i++ {
		if e.Tiles[i].JiggleT != 0 || e.Tiles[i].JiggleDelay != 0 {
			t.Fatalf("expected initial delayed wiggle to finish before 1.5s, tile %d has JiggleT=%v Delay=%v", i, e.Tiles[i].JiggleT, e.Tiles[i].JiggleDelay)
		}
	}

	// Step another 2.25s (total 3.75s) -> temporary glow fades completely to 0 so GPU sleeps at 0 FPS!
	for i := 0; i < 135; i++ {
		e.Step(FixedDT)
	}
	if e.ColorGlowT[c0] != 0 || e.ColorGlowT[c1] != 0 || e.Scene[63] != 0 {
		t.Fatalf("expected 3.5s start glow to settle to 0, got %v scene63=%v", e.ColorGlowT, e.Scene[63])
	}
	if e.IsAnimating() {
		t.Fatalf("expected IsAnimating() == false once start spotlight finishes (for 0-FPS battery idle)")
	}

	// Periodic random wiggle picks ONLY an alive active-color pearl (never Rainbow, Hidden, or off-color Hearts!) and settles cleanly!
	for k := 0; k < 8; k++ {
		idx := e.TriggerRandomActiveWiggle()
		if idx < 0 || !e.Tiles[idx].Alive || !e.isActiveColor(e.Tiles[idx].Color) || e.Tiles[idx].Special == SpecialRainbow || e.Tiles[idx].Special == SpecialHidden {
			t.Fatalf("TriggerRandomActiveWiggle picked invalid tile %d (color=%d special=%d active=%v)", idx, e.Tiles[idx].Color, e.Tiles[idx].Special, e.Active)
		}
		if e.Tiles[idx].JiggleT < 0.99 || !e.IsAnimating() {
			t.Fatalf("expected wiggling tile %d to trigger IsAnimating()", idx)
		}
		for s := 0; s < 40; s++ {
			e.Step(FixedDT)
		}
		if e.Tiles[idx].JiggleT != 0 {
			t.Fatalf("expected periodic wiggle on tile %d to settle within 0.67s, got %v", idx, e.Tiles[idx].JiggleT)
		}
	}
	if e.IsAnimating() {
		t.Fatalf("expected IsAnimating() == false after periodic wiggle settles")
	}

	// Finish C0 -> C2 unlocks immediately (2 active colors: C2 & C1), C2 glows AND queues a +0.85s delayed wiggle (NOT C1)!
	e.Remain[c0] = 0
	e.refillActiveColors()
	if e.Active[0] != c2 || e.Active[1] != c1 {
		t.Fatalf("after finishing C0, expected active [%d,%d], got [%d,%d]", c2, c1, e.Active[0], e.Active[1])
	}
	if e.ColorGlowT[c2] < 0.99 || e.ColorGlowT[c1] != 0 {
		t.Fatalf("expected newly unlocked C2 to trigger interior spotlight (and not C1), got %v", e.ColorGlowT)
	}
	for i := 0; i < e.TileCount; i++ {
		if int(e.Tiles[i].Color) == c2 && (e.Tiles[i].JiggleT != 0 || e.Tiles[i].JiggleDelay < 0.75) {
			t.Fatalf("expected newly unlocked C2 tile %d to delay wiggle (+0.85s), got T=%v Delay=%v", i, e.Tiles[i].JiggleT, e.Tiles[i].JiggleDelay)
		}
		if int(e.Tiles[i].Color) == c1 && (e.Tiles[i].JiggleT != 0 || e.Tiles[i].JiggleDelay != 0) {
			t.Fatalf("already-active C1 tile %d should not bulk-wiggle on C2 unlock", i)
		}
	}
	// After 0.90s (54 ticks), newly unlocked C2 tiles are wiggling while C1 stays calm!
	for i := 0; i < 54; i++ {
		e.Step(FixedDT)
	}
	for i := 0; i < e.TileCount; i++ {
		if int(e.Tiles[i].Color) == c2 && e.Tiles[i].JiggleT < 0.75 {
			t.Fatalf("expected newly unlocked C2 tile %d to wiggle at 0.90s, got JiggleT=%v", i, e.Tiles[i].JiggleT)
		}
		if int(e.Tiles[i].Color) == c1 && e.Tiles[i].JiggleT != 0 {
			t.Fatalf("already-active C1 tile %d must remain calm at 0.90s", i)
		}
	}

	// Finish C1 -> C3 (FINAL color) MUST NOT unlock while C2 is still incomplete! Only C2 is active!
	e.Remain[c1] = 0
	e.refillActiveColors()
	if e.Active[0] != c2 || e.Active[1] != -1 {
		t.Fatalf("after finishing C1 while C2 remains, expected SOLO active [%d,-1], got [%d,%d]", c2, e.Active[0], e.Active[1])
	}
	if e.ColorGlowT[c3] != 0 {
		t.Fatalf("final color C3 must not glow before unlocking")
	}

	// Finish C2 -> NOW final color C3 unlocks solo into Final-Color Victory Rush Mode:
	// ZERO gem highlights (ColorGlowT == 0) & ZERO jiggles since only one color is left!
	e.Remain[c2] = 0
	e.refillActiveColors()
	if e.Active[0] != c3 || e.Active[1] != -1 {
		t.Fatalf("after finishing C2, expected FINAL color [%d,-1], got [%d,%d]", c3, e.Active[0], e.Active[1])
	}
	if !e.IsFinalColorMode() {
		t.Fatalf("expected IsFinalColorMode() == true when only C3 remains")
	}
	if e.ColorGlowT[c3] != 0 {
		t.Fatalf("expected ZERO gem highlight in Final-Color Mode, got %v", e.ColorGlowT[c3])
	}
	for i := 0; i < e.TileCount; i++ {
		if e.Tiles[i].JiggleT != 0 || e.Tiles[i].JiggleDelay != 0 {
			t.Fatalf("expected ZERO jiggles in Final-Color Mode, tile %d has JiggleT=%v Delay=%v", i, e.Tiles[i].JiggleT, e.Tiles[i].JiggleDelay)
		}
	}
	if wig := e.TriggerRandomActiveWiggle(); wig >= 0 {
		t.Fatalf("expected TriggerRandomActiveWiggle() == -1 in Final-Color Mode, got %d", wig)
	}
}

func TestZeroVisualSpoilersAndCausalBlocker(t *testing.T) {
	var e Engine
	e.LoadCuratedLevel(2)

	blockedIdx := -1
	for i := 0; i < e.TileCount; i++ {
		if !e.Tiles[i].Alive {
			continue
		}
		flags := uint32(e.Scene[SceneTileOffset+i*8+6])
		if (flags & 2) != 0 {
			t.Fatalf("tile %d leaked unblocked spoiler bit 2 into GPU flags (%d)", i, flags)
		}
		if (flags & 16) != 0 {
			t.Fatalf("tile %d should not set permanent bit 16 glow flag (%d)", i, flags)
		}
		if !isTileUnblocked(e.Tiles[:e.TileCount], i, e.GridCols, e.GridRows) && blockedIdx < 0 {
			blockedIdx = i
		}
	}
	if blockedIdx < 0 {
		t.Fatalf("expected interlocking blocked tiles on 5x5 Jewel Heart")
	}

	if e.TapTile(blockedIdx) {
		t.Fatalf("blocked tile %d should not be freed", blockedIdx)
	}
	if e.LastBlockerIdx < 0 || e.BlockerFlashT <= 0 {
		t.Fatalf("expected causal blocker index and flash pulse, got idx=%d flash=%v", e.LastBlockerIdx, e.BlockerFlashT)
	}
}

func TestSmartPinchRescueHintAndScoreDeductions(t *testing.T) {
	var e Engine
	e.LoadCuratedLevel(2)

	for s := 0; s < 3; s++ {
		mv := -1
		for i := 0; i < e.TileCount; i++ {
			if e.Tiles[i].Alive && e.isActiveColor(e.Tiles[i].Color) && isTileUnblocked(e.Tiles[:e.TileCount], i, e.GridCols, e.GridRows) {
				mv = i
				break
			}
		}
		if mv < 0 {
			break
		}
		e.TapTile(mv)
	}
	scoreBeforeHint := e.Score
	if scoreBeforeHint < 300 {
		t.Fatalf("expected >= 300 score after direct stitches, got %d", scoreBeforeHint)
	}

	hIdx := e.ComputeHint()
	if hIdx < 0 {
		t.Fatalf("expected valid hint on open board, got %d", hIdx)
	}
	if e.Score != scoreBeforeHint-HintScorePenalty {
		t.Fatalf("expected score %d after hint (-%d), got %d", scoreBeforeHint-HintScorePenalty, HintScorePenalty, e.Score)
	}

	if !e.Undo() {
		t.Fatalf("expected Undo to succeed")
	}
	if e.Streak != 0 || e.UndoUsed != 1 {
		t.Fatalf("expected Undo to reset streak and increment UndoUsed")
	}

	// Force dead-end pinch -> Hint returns HintNeedsUndo (-2)
	e.TrayLen = TrayCapacity
	for i := 0; i < TrayCapacity; i++ {
		for c := uint8(0); c < NumColors; c++ {
			if !e.isActiveColor(c) {
				e.Tray[i] = c
				break
			}
		}
	}
	for i := 0; i < e.TileCount; i++ {
		if e.Tiles[i].Alive && e.isActiveColor(e.Tiles[i].Color) && isTileUnblocked(e.Tiles[:e.TileCount], i, e.GridCols, e.GridRows) {
			e.Tiles[i].Color = e.Tray[0]
		}
	}
	if rescue := e.ComputeHint(); rescue != HintNeedsUndo {
		t.Fatalf("expected HintNeedsUndo (%d) in dead-end pinch, got %d", HintNeedsUndo, rescue)
	}
}

func TestDailyStitchAndEndlessMandalaRotate4ThemesAndThreeStar100Pct(t *testing.T) {
	var e Engine
	var eDaily, eSeed Engine
	var seenDaily [NumThemes]bool
	var seenMandala [NumThemes]bool

	// Verify Daily Stitch is literally identical to entering that YYYYMMDD date as a custom seed!
	eDaily.LoadDaily(20261125)
	eSeed.LoadMandala(20261125)
	if eDaily.ThemeIndex != eSeed.ThemeIndex || eDaily.TileCount != eSeed.TileCount {
		t.Fatalf("Daily 20261125 must match custom seed 20261125! daily=(t=%d n=%d) seed=(t=%d n=%d)",
			eDaily.ThemeIndex, eDaily.TileCount, eSeed.ThemeIndex, eSeed.TileCount)
	}
	for i := 0; i < eDaily.TileCount; i++ {
		if eDaily.Tiles[i] != eSeed.Tiles[i] {
			t.Fatalf("Daily 20261125 tile %d mismatch vs custom seed 20261125", i)
		}
	}
	// Verify exact uint32 seed round-trip via State[52..53]
	reconstructed := uint32(eDaily.State[52]) | (uint32(eDaily.State[53]) << 16)
	if reconstructed != 20261125 {
		t.Fatalf("expected reconstructed uint32 seed 20261125, got %d", reconstructed)
	}

	for d := uint32(0); d < 40; d++ {
		dateKey := uint32(20261101) + d
		e.LoadDaily(dateKey)
		seenDaily[e.ThemeIndex] = true

		var aliveMask uint64
		for i := 0; i < e.TileCount; i++ {
			aliveMask |= (uint64(1) << uint(i))
		}
		st := solverState{
			aliveMask: aliveMask,
			remain:    e.Remain,
			active:    e.Active,
			queue:     e.ColorQueue,
			queueLen:  e.QueueLen,
			queuePos:  e.QueuePos,
		}
		starLimit := ThreeStarTrayLimit(e.HoopCount)
		if ok, _ := solveWithTrayBudget(e.Tiles[:e.TileCount], e.GridCols, e.GridRows, st, starLimit, 16000); !ok {
			t.Fatalf("Daily Stitch %d (theme %d, n=%d) not 3-star solvable within trayLimit=%d!", dateKey, e.ThemeIndex, e.HoopCount, starLimit)
		}
	}

	for seed := uint32(100001); seed <= 100040; seed++ {
		e.LoadMandala(seed)
		seenMandala[e.ThemeIndex] = true
		var aliveMask uint64
		for i := 0; i < e.TileCount; i++ {
			aliveMask |= (uint64(1) << uint(i))
		}
		st := solverState{
			aliveMask: aliveMask,
			remain:    e.Remain,
			active:    e.Active,
			queue:     e.ColorQueue,
			queueLen:  e.QueueLen,
			queuePos:  e.QueuePos,
		}
		starLimit := ThreeStarTrayLimit(e.HoopCount)
		if ok, _ := solveWithTrayBudget(e.Tiles[:e.TileCount], e.GridCols, e.GridRows, st, starLimit, 16000); !ok {
			t.Fatalf("Endless seed %d (theme %d, n=%d) not 3-star solvable within trayLimit=%d!", seed, e.ThemeIndex, e.HoopCount, starLimit)
		}
	}

	for th := 0; th < NumCoreThemes; th++ {
		if !seenDaily[th] || !seenMandala[th] {
			t.Fatalf("Core theme %d missed in Daily/Endless rotation", th)
		}
	}
	if seenDaily[ThemeChristmas] || seenMandala[ThemeChristmas] {
		t.Fatalf("Seasonal ThemeChristmas must stay isolated from Daily/Endless core theme rotation")
	}
}

func TestSolar24hContinuity(t *testing.T) {
	prev := ComputeSolarLighting(0)
	for h := 0.25; h <= 24.0; h += 0.25 {
		cur := ComputeSolarLighting(float32(h))
		if math.IsNaN(float64(cur.SunDirX)) || math.IsNaN(float64(cur.DaylightFactor)) {
			t.Fatalf("NaN solar value at h=%v", h)
		}
		if math.Abs(float64(cur.DaylightFactor-prev.DaylightFactor)) > 0.22 {
			t.Fatalf("discontinuous solar jump at h=%v", h)
		}
		prev = cur
	}
}

func TestHeartPearlsEarlyBonusAndCustomJsonLevel(t *testing.T) {
	var e Engine

	// 1. Verify 64-tile 8x8 Grand Masterpiece (62 stitches + 2 Rainbows = 64 tiles) loads cleanly via CustomLevelBuf!
	art64 := CuratedArtworks[49] // 8x8 Grand Jewel Rose (62 stitches + 2 Rainbows = 64 tiles)
	e.CustomLevelBuf[0] = float32(art64.ID)
	e.CustomLevelBuf[1] = 0
	e.CustomLevelBuf[2] = 0
	e.CustomLevelBuf[3] = 8
	e.CustomLevelBuf[4] = 8
	e.CustomLevelBuf[5] = 11
	e.CustomLevelBuf[6] = float32(art64.Seed & 0xFFFF)
	e.CustomLevelBuf[7] = float32((art64.Seed >> 16) & 0xFFFF)
	e.CustomLevelBuf[8] = 0
	e.CustomLevelBuf[9] = float32(art64.MaxHearts)
	e.CustomLevelBuf[10] = float32(art64.MaxRainbows)
	e.CustomLevelBuf[11] = float32(art64.MaxHidden)
	e.CustomLevelBuf[12] = float32(art64.MaxLocked)
	e.CustomLevelBuf[13] = float32(art64.BoardShape)
	for i, sp := range art64.Stitches {
		off := CustomLevelHeaderLen + i*4
		e.CustomLevelBuf[off+0] = sp.X
		e.CustomLevelBuf[off+1] = sp.Z
		e.CustomLevelBuf[off+2] = float32(sp.Color)
		e.CustomLevelBuf[off+3] = float32(sp.Layer)
	}
	if !e.LoadCustomLevel(len(art64.Stitches)) || e.TileCount != 64 || e.HoopCount != 62 {
		t.Fatalf("expected 64-tile (62 hoop + 2 rainbow) 8x8 custom JSON load, got tiles=%d hoop=%d", e.TileCount, e.HoopCount)
	}

	// 1b. Verify sculpted square .1 fun board shape loads cleanly via CustomLevelBuf[13]!
	artFun := CuratedArtworks[LevelsPerChapter+40] // Cyber Arcade L41 Space Invader (8x8, 34 tiles)
	e.CustomLevelBuf[0] = float32(artFun.ID)
	e.CustomLevelBuf[1] = float32(artFun.Chapter)
	e.CustomLevelBuf[2] = float32(artFun.Theme)
	e.CustomLevelBuf[3] = float32(artFun.Cols)
	e.CustomLevelBuf[4] = float32(artFun.Rows)
	e.CustomLevelBuf[5] = float32(artFun.Difficulty)
	e.CustomLevelBuf[6] = float32(artFun.Seed & 0xFFFF)
	e.CustomLevelBuf[7] = float32((artFun.Seed >> 16) & 0xFFFF)
	e.CustomLevelBuf[8] = 0
	e.CustomLevelBuf[9] = float32(artFun.MaxHearts)
	e.CustomLevelBuf[10] = float32(artFun.MaxRainbows)
	e.CustomLevelBuf[11] = float32(artFun.MaxHidden)
	e.CustomLevelBuf[12] = float32(artFun.MaxLocked)
	e.CustomLevelBuf[13] = float32(artFun.BoardShape)
	for i, sp := range artFun.Stitches {
		off := CustomLevelHeaderLen + i*4
		e.CustomLevelBuf[off+0] = sp.X
		e.CustomLevelBuf[off+1] = sp.Z
		e.CustomLevelBuf[off+2] = float32(sp.Color)
		e.CustomLevelBuf[off+3] = float32(sp.Layer)
	}
	wantFunCells := boardShapeCells(artFun.BoardShape, artFun.Cols, artFun.Rows)
	if !e.LoadCustomLevel(len(artFun.Stitches)) || e.TileCount != len(wantFunCells) {
		t.Fatalf("expected sculpted BoardShape custom JSON load with %d tiles, got %d", len(wantFunCells), e.TileCount)
	}
	for i, wc := range wantFunCells {
		if e.Tiles[i].Col != wc.c || e.Tiles[i].Row != wc.r {
			t.Fatalf("sculpted custom load tile %d mismatch (%d,%d) != (%d,%d)", i, e.Tiles[i].Col, e.Tiles[i].Row, wc.c, wc.r)
		}
	}

	// 2. Load a custom JSON-staged zero-blocker level (NoBlockers=true, MaxHearts=2) via CustomLevelBuf
	art := CuratedArtworks[1] // 16 stitches
	e.CustomLevelBuf[0] = 99
	e.CustomLevelBuf[1] = 1
	e.CustomLevelBuf[2] = 1
	e.CustomLevelBuf[3] = 5
	e.CustomLevelBuf[4] = 5
	e.CustomLevelBuf[5] = 1
	e.CustomLevelBuf[6] = 777
	e.CustomLevelBuf[7] = 0
	e.CustomLevelBuf[8] = 1 // bit 0 = NoBlockers
	e.CustomLevelBuf[9] = 2 // 2 hearts
	e.CustomLevelBuf[10] = 0
	e.CustomLevelBuf[11] = 0
	e.CustomLevelBuf[12] = 0
	e.CustomLevelBuf[13] = 0
	count := 16 // 16 perimeter tiles on 5x5 -> 100% zero blockers!
	for i := 0; i < count; i++ {
		sp := art.Stitches[i]
		off := CustomLevelHeaderLen + i*4
		e.CustomLevelBuf[off+0] = sp.X
		e.CustomLevelBuf[off+1] = sp.Z
		e.CustomLevelBuf[off+2] = float32(sp.Color)
		e.CustomLevelBuf[off+3] = float32(sp.Layer)
	}
	if !e.LoadCustomLevel(count) {
		t.Fatalf("LoadCustomLevel failed")
	}
	if e.LevelIndex != 99 || e.ThemeIndex != 1 || e.TileCount != count {
		t.Fatalf("unexpected custom level state: lvl=%d theme=%d tiles=%d", e.LevelIndex, e.ThemeIndex, e.TileCount)
	}
	for i := 0; i < e.TileCount; i++ {
		if !isTileUnblocked(e.Tiles[:e.TileCount], i, e.GridCols, e.GridRows) {
			t.Fatalf("NoBlockers custom level tile %d (%d,%d dir=%d) should be unblocked on tap 1", i, e.Tiles[i].Col, e.Tiles[i].Row, e.Tiles[i].Dir)
		}
	}

	// 3. Placing a Heart Pearl early yields strictly MORE bonus points than placing it late!
	var heartIndices []int
	for i := 0; i < e.TileCount; i++ {
		if e.Tiles[i].IsHeart {
			heartIndices = append(heartIndices, i)
		}
	}
	if len(heartIndices) != 2 {
		t.Fatalf("expected 2 Heart Pearls, got %d", len(heartIndices))
	}
	earlyIdx := -1
	for _, hi := range heartIndices {
		if e.isActiveColor(e.Tiles[hi].Color) {
			earlyIdx = hi
			break
		}
	}
	if earlyIdx < 0 {
		t.Fatalf("expected at least 1 Heart Pearl on an active start color")
	}
	if !e.TapTile(earlyIdx) {
		t.Fatalf("expected early active Heart Pearl tap to succeed")
	}
	earlyBonus := e.LastHeartBonus
	if e.HeartClearEvents != 1 || earlyBonus < 1600 {
		t.Fatalf("expected early Heart bonus >= 1600 & HeartClearEvents==1, got bonus=%d ev=%d", earlyBonus, e.HeartClearEvents)
	}

	// Verify Heart Pearl bonus is strictly independent of streak multiplier (even at higher streak later, bonus decays cleanly!)
	for step := 0; step < 30 && e.Phase != PhaseComplete; step++ {
		h := e.ComputeHint()
		if h < 0 {
			break
		}
		e.TapTile(h)
	}
	if e.HeartClearEvents != 2 {
		t.Fatalf("expected both Heart Pearls cleared, got HeartClearEvents=%d", e.HeartClearEvents)
	}
	if e.LastHeartBonus >= earlyBonus {
		t.Fatalf("expected later Heart bonus (%d) < early Heart bonus (%d)", e.LastHeartBonus, earlyBonus)
	}
	if e.LastHeartBonus < e.Tuning.HeartBonusMin || earlyBonus > e.Tuning.HeartBonusMax {
		t.Fatalf("Heart bonuses out of configured bounds [%d..%d]: early=%d late=%d",
			e.Tuning.HeartBonusMin, e.Tuning.HeartBonusMax, earlyBonus, e.LastHeartBonus)
	}
}

func TestSeeded4DifficultiesAndSpecialPearlRules(t *testing.T) {
	var e Engine
	e.SetTimeOfDayHours(12.5)

	// 1. Verify all 4 seeded difficulty tiers (Easy 5x5 -> Extreme 8x8) are 100% 3-star solvable with exact special rules!
	type diffExpect struct {
		tier     int
		dim      int
		rainbows bool
		hidden   bool
		locked   bool
	}
	specs := []diffExpect{
		{SeedDiffEasy, 5, false, false, false},
		{SeedDiffMedium, 6, true, false, false},
		{SeedDiffHard, 7, true, true, false},
		{SeedDiffExtreme, 8, true, true, true},
	}

	for _, sp := range specs {
		for _, seed := range []uint32{20261125, 482913} {
			e.LoadMandalaWithDifficulty(seed, sp.tier)
			if e.GridCols != sp.dim || e.GridRows != sp.dim {
				t.Fatalf("seed %d tier %d: expected %dx%d, got %dx%d", seed, sp.tier, sp.dim, sp.dim, e.GridCols, e.GridRows)
			}
			hearts, rainbows, hidden, locked := 0, 0, 0, 0
			for i := 0; i < e.TileCount; i++ {
				switch e.Tiles[i].Special {
				case SpecialHeart:
					hearts++
				case SpecialRainbow:
					rainbows++
				case SpecialHidden:
					hidden++
				case SpecialLocked:
					locked++
				}
			}
			if hearts < 1 {
				t.Fatalf("seed %d tier %d: expected >=1 Heart Pearl", seed, sp.tier)
			}
			if sp.rainbows != (rainbows > 0) {
				t.Fatalf("seed %d tier %d: expected rainbows=%v, got %d", seed, sp.tier, sp.rainbows, rainbows)
			}
			if sp.hidden != (hidden > 0) {
				t.Fatalf("seed %d tier %d: expected hidden=%v, got %d", seed, sp.tier, sp.hidden, hidden)
			}
			if sp.locked != (locked > 0) {
				t.Fatalf("seed %d tier %d: expected locked=%v, got %d", seed, sp.tier, sp.locked, locked)
			}

			// Verify Rainbow wiggle is completely disabled (no special-pearl wiggles!)
			if rw := e.TriggerRandomRainbowWiggle(); rw != -1 {
				t.Fatalf("seed %d tier %d: TriggerRandomRainbowWiggle must return -1 (disabled), got %d", seed, sp.tier, rw)
			}

			// Verify Locked pearl rejects tap while adjacent pearls exist & sets directional lock bits!
			if sp.locked {
				lockedIdx := -1
				for i := 0; i < e.TileCount; i++ {
					if e.Tiles[i].Special == SpecialLocked {
						lockedIdx = i
						break
					}
				}
				if lockedIdx < 0 {
					t.Fatalf("expected locked tile")
				}
				flags := uint32(e.Scene[SceneTileOffset+lockedIdx*8+6])
				if (flags&256) == 0 || ((flags>>10)&15) == 0 {
					t.Fatalf("locked tile %d missing lock overlay or directional neighbor bits (flags=%d)", lockedIdx, flags)
				}
				prevLockedTap := e.LockedTapEvents
				if e.TapTile(lockedIdx) {
					t.Fatalf("locked tile %d must reject tap while orthogonal neighbors remain", lockedIdx)
				}
				if e.LockedTapEvents != prevLockedTap+1 {
					t.Fatalf("expected LockedTapEvents to increment")
				}
			}

			// Solve entire board to a score-based 3-star rating (within the 3-star tray limit)!
			if mode := playForThreeStars(&e, func() { e.LoadMandalaWithDifficulty(seed, sp.tier) }); mode < 0 {
				t.Fatalf("seed %d tier %d: expected 3-star completion, got phase=%d stars=%d (score=%d < Star3=%d, directPerfect=%d)",
					seed, sp.tier, e.Phase, e.Stars, e.Score, e.Star3Threshold, e.DirectPerfectScore)
			}
		}
	}

	// 2. Verify live config.json SetTuning immediately updates lighting & penalties
	e.LoadCuratedLevel(2)
	baseLight := e.Scene[11]
	e.SetTuning(TuningTopLight, 1.5)
	if math.Abs(float64(e.Scene[11]-baseLight*1.5)) > 0.02 {
		t.Fatalf("expected SetTuning(TopLight, 1.5) to scale Scene[11] from %v to %v, got %v", baseLight, baseLight*1.5, e.Scene[11])
	}
	e.SetTuning(TuningTopLight, 1.0)
}

func TestFinalColorVictoryRushAndAutoQueue(t *testing.T) {
	var e Engine
	// Start with a clean custom board of 3 tiles all of color 0 in a blocked chain:
	// tile 0 at (0,0) DirRight -> blocked by tile 1 at (1,0) DirRight -> blocked by tile 2 at (2,0) DirRight (unblocked!)
	// Plus tile 3 at (1,1) SpecialLocked (adjacent to tile 1) DirDown (unblocked once tile 1 clears!).
	e.LoadCuratedLevel(0)
	e.GridCols = 4
	e.GridRows = 4
	e.TileCount = 4
	e.HoopCount = 4
	e.Phase = PhasePlaying
	e.TrayLen = 0
	e.AutoQueueLen = 0
	e.BlockedEvents = 0
	e.LockedTapEvents = 0
	e.QueueEvents = 0
	for c := 0; c < NumColors; c++ {
		e.Remain[c] = 0
		e.ColorGlowT[c] = 0
	}
	e.Remain[0] = 4
	e.ColorQueue = [NumColors]uint8{0}
	e.QueueLen = 1
	e.QueuePos = 1
	e.Active = [ActiveSlots]int{0, -1}
	for i := 0; i < 4; i++ {
		e.HoopPearls[i] = HoopPearl{Color: 0, Claimed: false, Stitched: false}
	}
	e.Tiles[0] = Tile{Col: 0, Row: 0, Color: 0, Dir: DirRight, Alive: true}
	e.Tiles[1] = Tile{Col: 1, Row: 0, Color: 0, Dir: DirRight, Alive: true}
	e.Tiles[2] = Tile{Col: 2, Row: 0, Color: 0, Dir: DirRight, Alive: true}
	e.Tiles[3] = Tile{Col: 1, Row: 1, Color: 0, Dir: DirDown, Alive: true, Special: SpecialLocked}
	e.syncBuffers()

	if !e.IsFinalColorMode() || e.State[61] != 1 {
		t.Fatalf("expected Final-Color Mode active (State[61]=%v)", e.State[61])
	}

	// Tap blocked tile 0, blocked tile 1, AND locked tile 3 BEFORE clearing tile 2!
	// MUST produce ZERO errors (BlockedEvents == 0, LockedTapEvents == 0) and queue all 3!
	if !e.TapTile(0) || !e.TapTile(1) || !e.TapTile(3) {
		t.Fatalf("expected Final-Color taps on blocked/locked tiles to queue cleanly and return true")
	}
	if e.BlockedEvents != 0 || e.LockedTapEvents != 0 {
		t.Fatalf("expected ZERO error events in Final-Color Mode, got blocked=%d locked=%d", e.BlockedEvents, e.LockedTapEvents)
	}
	if e.AutoQueueLen != 3 || e.QueueEvents != 3 {
		t.Fatalf("expected 3 queued tiles & 3 queue events, got len=%d events=%d", e.AutoQueueLen, e.QueueEvents)
	}
	// Verify queued GPU flag bit 16 is set ONLY on queued tiles (not tile 2)
	if (uint32(e.Scene[SceneTileOffset+0*8+6]) & 16) == 0 {
		t.Fatalf("expected queued tile 0 to expose GPU bit 16")
	}
	if (uint32(e.Scene[SceneTileOffset+2*8+6]) & 16) != 0 {
		t.Fatalf("un-queued tile 2 must NOT set GPU bit 16")
	}

	// Now tap ONLY the unblocked front tile 2 -> stepping should domino-resolve tiles 1 -> 0 & 3 automatically to PhaseComplete!
	if !e.TapTile(2) {
		t.Fatalf("expected TapTile(2) to succeed")
	}
	for s := 0; s < 60; s++ {
		e.Step(FixedDT)
	}
	if e.Phase != PhaseComplete {
		t.Fatalf("expected AutoQueue domino cascade to reach PhaseComplete automatically, got phase=%d alive0=%v alive1=%v alive3=%v queueLen=%d",
			e.Phase, e.Tiles[0].Alive, e.Tiles[1].Alive, e.Tiles[3].Alive, e.AutoQueueLen)
	}
	if e.AutoQueueLen != 0 {
		t.Fatalf("expected AutoQueueLen cleared on completion, got %d", e.AutoQueueLen)
	}
}

func TestOptimalHintNeverSabotagesWhenNoDirectColorAvailable(t *testing.T) {
	var e Engine
	e.LoadCuratedLevel(0)
	e.GridCols = 4
	e.GridRows = 4
	e.Phase = PhasePlaying
	e.AutoQueueLen = 0
	// Scenario: Tray already holds 4/5 pearls (only 1 slot left!).
	// Active color = 0 (2 pearls left). Next queued color = 1 (1 pearl left). Color 2 is ALREADY FINISHED (dead surplus!).
	// NO active color 0 tile is currently unblocked!
	// - Tile 0 (index 0): DEAD color 2, unblocked (SABOTAGE TRAP! Putting it in tray fills 5/5 -> instant Tray Full loss!)
	// - Tile 1 (index 1): Color 1 (unblocked, blocks NOTHING -> SABOTAGE TRAP! Fills 5/5 -> instant Tray Full loss!)
	// - Tile 2 (index 2): Color 1 (unblocked, directly unblocks Tile 3 & Tile 4 of active color 0 -> ONLY WINNING MOVE!)
	// - Tile 3 (index 3): Active color 0, blocked ONLY by Tile 2!
	// - Tile 4 (index 4): Active color 0, blocked ONLY by Tile 2!
	e.Tray = [TrayCapacity]uint8{3, 3, 3, 3, 0}
	e.TrayLen = 4
	e.TrayUses = 4
	for c := 0; c < NumColors; c++ {
		e.Remain[c] = 0
	}
	e.Remain[0] = 2
	e.Remain[1] = 2
	e.Remain[3] = 4 // matches the 4 tray pearls once color 3 activates later
	e.ColorQueue = [NumColors]uint8{0, 1, 3}
	e.QueueLen = 3
	e.QueuePos = 1
	e.Active = [ActiveSlots]int{0, -1}
	e.HoopCount = 8
	for i := 0; i < 8; i++ {
		c := uint8(0)
		if i >= 2 && i < 4 {
			c = 1
		} else if i >= 4 {
			c = 3
		}
		e.HoopPearls[i] = HoopPearl{Color: c, Claimed: false}
	}
	e.TileCount = 5
	e.Tiles[0] = Tile{Col: 0, Row: 0, Color: 2, Dir: DirUp, Alive: true}    // Dead color trap!
	e.Tiles[1] = Tile{Col: 3, Row: 0, Color: 1, Dir: DirRight, Alive: true} // Useless tray trap!
	e.Tiles[2] = Tile{Col: 2, Row: 2, Color: 1, Dir: DirRight, Alive: true} // OPTIMAL: unblocks Tile 3 & Tile 4!
	e.Tiles[3] = Tile{Col: 1, Row: 2, Color: 0, Dir: DirRight, Alive: true} // Blocked by Tile 2
	e.Tiles[4] = Tile{Col: 0, Row: 2, Color: 0, Dir: DirRight, Alive: true} // Blocked by Tile 2 & 3
	e.syncBuffers()

	mv := e.ComputeHint()
	if mv != 2 {
		t.Fatalf("Optimal Hint MUST pick tile 2 (the ONLY winning move), got %d (sabotage trap!)", mv)
	}

	// Now verify that following ComputeHint() step-by-step wins cleanly!
	for step := 0; step < 10 && e.Phase != PhaseComplete; step++ {
		h := e.ComputeHint()
		if h < 0 {
			t.Fatalf("expected winning hint at step %d, got %d", step, h)
		}
		if !e.TapTile(h) {
			t.Fatalf("hint move %d failed TapTile at step %d", h, step)
		}
	}
	if e.Phase != PhaseComplete {
		t.Fatalf("expected following Optimal Hints to win cleanly, got phase=%d", e.Phase)
	}

	// Also verify a true dead-end board (all 5 tray slots full, 0 direct moves) returns HintNeedsUndo (-2) with ZERO sabotage!
	e.TrayLen = 5
	e.Phase = PhaseTrayFull
	e.HintTileIdx = -1
	deadHint := e.ComputeHint()
	if deadHint != HintNeedsUndo {
		t.Fatalf("expected HintNeedsUndo (-2) on dead-end board, got %d", deadHint)
	}
}

func TestIntroUnravelAnimationLifecycle(t *testing.T) {
	var e Engine
	e.LoadCuratedLevel(0)
	e.StartIntroUnravel()

	if !e.IntroActive || e.State[64] != 1 {
		t.Fatalf("expected IntroActive=true and State[64]=1 immediately after StartIntroUnravel")
	}
	if !e.IsAnimating() {
		t.Fatalf("expected IsAnimating()=true while IntroActive")
	}
	// All 14 hoop pearls should initially be stitched on hoop, and all 14 board tiles hidden in GPU scene buffer!
	for h := 0; h < e.HoopCount; h++ {
		if !e.HoopPearls[h].Stitched {
			t.Fatalf("hoop pearl %d should start stitched during intro", h)
		}
	}
	for i := 0; i < e.TileCount; i++ {
		flags := uint32(e.Scene[SceneTileOffset+i*8+6])
		if (flags & 1) != 0 {
			t.Fatalf("board tile %d should be hidden (alive GPU bit 0) at intro start", i)
		}
	}
	// Taps must be ignored while intro is playing
	if e.TapTile(0) {
		t.Fatalf("TapTile must return false while IntroActive")
	}

	// At 1.5s (90 ticks) the welcome logo & finished embroidery should still be held serenely intact!
	for s := 0; s < 90; s++ {
		e.Step(FixedDT)
	}
	if !e.IntroActive {
		t.Fatalf("expected IntroActive=true at 1.5s during unhurried welcome hold")
	}

	// Step another 280 ticks (total ~6.16s at 60Hz) — intro should complete naturally and reveal every board tile!
	for s := 0; s < 280; s++ {
		e.Step(FixedDT)
	}
	if e.IntroActive || e.State[64] != 0 {
		t.Fatalf("expected IntroActive to finish within 6.2s, elapsed=%.2f hiddenMask=%x", e.IntroElapsed, e.IntroHiddenMask)
	}
	for h := 0; h < e.HoopCount; h++ {
		if e.HoopPearls[h].Stitched {
			t.Fatalf("hoop pearl %d should be unstitched after intro finishes", h)
		}
	}
	for i := 0; i < e.TileCount; i++ {
		flags := uint32(e.Scene[SceneTileOffset+i*8+6])
		if (flags & 1) == 0 {
			t.Fatalf("board tile %d should be visible (GPU bit 1) after intro finishes", i)
		}
	}

	// Also verify SkipIntroUnravel finishes immediately on frame 0
	e.StartIntroUnravel()
	if !e.IntroActive {
		t.Fatalf("expected IntroActive after restart")
	}
	e.SkipIntroUnravel()
	if e.IntroActive || e.IntroHiddenMask != 0 {
		t.Fatalf("expected SkipIntroUnravel to clear IntroActive & IntroHiddenMask immediately")
	}
}

func TestLoadMandalaStyledThemeOverride(t *testing.T) {
	var e Engine
	for theme := 0; theme < NumThemes; theme++ {
		e.LoadMandalaStyled(424242, SeedDiffEasy, theme)
		if e.Mode != 1 {
			t.Fatalf("expected Mode=1, got %d", e.Mode)
		}
		if e.ThemeIndex != theme {
			t.Fatalf("expected explicit theme %d, got %d", theme, e.ThemeIndex)
		}
		if e.GridCols != 5 || e.GridRows != 5 {
			t.Fatalf("expected Easy 5x5 grid, got %dx%d", e.GridCols, e.GridRows)
		}
	}
	// Negative theme falls back to deterministic ThemeForMandala(seed)
	e.LoadMandalaStyled(424242, SeedDiffHard, -1)
	wantTheme := ThemeForMandala(424242)
	if e.ThemeIndex != wantTheme {
		t.Fatalf("expected random theme %d for theme=-1, got %d", wantTheme, e.ThemeIndex)
	}
	if e.GridCols != 7 || e.GridRows != 7 {
		t.Fatalf("expected Hard 7x7 grid, got %dx%d", e.GridCols, e.GridRows)
	}
}

func TestCustomModeGeneratorSolvableAndThreeStar(t *testing.T) {
	cases := []struct {
		name   string
		seed   uint32
		theme  int
		cols   int
		rows   int
		colors int
		mask   uint32
	}{
		{"5x5_3col_plain", 111111, 0, 5, 5, 3, 0},
		{"6x5_4col_hearts_rainbow", 222222, 1, 6, 5, 4, SpecialMaskHeart | SpecialMaskRainbow},
		{"7x6_5col_hidden_locked", 333333, 2, 7, 6, 5, SpecialMaskHidden | SpecialMaskLocked},
		{"8x8_6col_all_specials", 444444, 3, 8, 8, 6, SpecialMaskHeart | SpecialMaskRainbow | SpecialMaskHidden | SpecialMaskLocked},
	}

	for _, tc := range cases {
		var e Engine
		e.LoadCustomGenerated(tc.seed, tc.theme, tc.cols, tc.rows, tc.colors, tc.mask)
		if e.Mode != 3 {
			t.Fatalf("%s: expected Mode=3 (custom), got %d", tc.name, e.Mode)
		}
		if e.ThemeIndex != tc.theme {
			t.Fatalf("%s: expected theme %d, got %d", tc.name, tc.theme, e.ThemeIndex)
		}
		if e.GridCols != tc.cols || e.GridRows != tc.rows {
			t.Fatalf("%s: expected grid %dx%d, got %dx%d", tc.name, tc.cols, tc.rows, e.GridCols, e.GridRows)
		}

		// Verify board is solvable to PhaseComplete via ComputeHint()!
		for step := 0; step < e.TileCount+12 && e.Phase != PhaseComplete; step++ {
			mv := e.ComputeHint()
			if mv < 0 {
				t.Fatalf("%s: ComputeHint returned %d at step %d (not cleanly solvable!)", tc.name, mv, step)
			}
			if !e.TapTile(mv) {
				t.Fatalf("%s: TapTile(%d) failed at step %d", tc.name, mv, step)
			}
		}
		if e.Phase != PhaseComplete {
			t.Fatalf("%s: failed to complete custom board, phase=%d", tc.name, e.Phase)
		}
	}
}

func TestBitboardMatchesReferenceAndFlowQuality(t *testing.T) {
	var e Engine
	// Verify bitboard rayMask/adjMask/revRay match O(N^2) reference on every 8x8 finale & sculpted breather!
	for _, lvl := range []int{2, 10, 20, 49, 90, 99, 135, 149, 195, 199} {
		e.LoadCuratedLevel(lvl)
		tiles := e.Tiles[:e.TileCount]
		bb := buildBoardBitboards(tiles)
		full := fullMask(e.TileCount)
		// Check full mask + several sparse masks
		masks := []uint64{full, full &^ 0x5555555555555555, full &^ 0x0F0F0F0F0F0F0F0F, full & 0xFFFF}
		for _, mask := range masks {
			for i := 0; i < e.TileCount; i++ {
				wantUnblocked := isUnblockedMask(tiles, mask, i, e.GridCols, e.GridRows)
				gotUnblocked := isUnblockedBB(&bb, mask, i)
				if wantUnblocked != gotUnblocked {
					t.Fatalf("lvl %d tile %d mask %x: isUnblockedBB=%v want %v", lvl, i, mask, gotUnblocked, wantUnblocked)
				}
				wantPlayable := isPlayableMask(tiles, mask, i, e.GridCols, e.GridRows)
				gotPlayable := isPlayableBB(tiles, &bb, mask, i)
				if wantPlayable != gotPlayable {
					t.Fatalf("lvl %d tile %d mask %x: isPlayableBB=%v want %v", lvl, i, mask, gotPlayable, wantPlayable)
				}
			}
		}
		// Verify inviting flow opening: at least 1 immediate playable direct stitch on turn 0
		st := solverState{
			aliveMask: full,
			remain:    e.Remain,
			active:    e.Active,
			queue:     e.ColorQueue,
			queueLen:  e.QueueLen,
			queuePos:  e.QueuePos,
		}
		directOpen := countPlayableDirectMovesBB(tiles, &bb, &st)
		if directOpen < 1 {
			t.Fatalf("lvl %d (%s): expected >=1 immediate direct stitch on turn 0 via scoreBoardFlow, got %d", lvl, CuratedArtworks[lvl].Name, directOpen)
		}
	}
}

func TestNoSpecialPearlWigglesAndBlockedHiddenRevealsOnActiveColor(t *testing.T) {
	var e Engine
	// Load 8x8 L50 Masterpiece (has Hearts, Rainbows, Hidden, and Locked pearls!)
	e.LoadCuratedLevel(49)

	// 1. TriggerRandomActiveWiggle across 64 rolls must NEVER pick Rainbow, Hidden, or non-active Hearts!
	for r := 0; r < 64; r++ {
		idx := e.TriggerRandomActiveWiggle()
		if idx < 0 {
			t.Fatalf("expected active wiggle candidate at roll %d", r)
		}
		tl := e.Tiles[idx]
		if !e.isActiveColor(tl.Color) {
			t.Fatalf("roll %d: wiggled non-active color tile %d (color=%d special=%d active=%v)", r, idx, tl.Color, tl.Special, e.Active)
		}
		if tl.Special == SpecialRainbow || tl.Special == SpecialHidden {
			t.Fatalf("roll %d: must NEVER wiggle Rainbow or Hidden pearl (tile %d special=%d)", r, idx, tl.Special)
		}
	}
	if rw := e.TriggerRandomRainbowWiggle(); rw != -1 {
		t.Fatalf("TriggerRandomRainbowWiggle must always return -1, got %d", rw)
	}

	// 2. Load Hidden Showcase (L22, index 21): verify ALL Hidden pearls start concealed,
	// AND a BLOCKED Hidden pearl reveals immediately the moment its color activates (with ZERO wiggle)!
	e.LoadCuratedLevel(21)
	hiddenIdx := -1
	for i := 0; i < e.TileCount; i++ {
		if e.Tiles[i].Special == SpecialHidden {
			if e.Tiles[i].Revealed {
				t.Fatalf("L22 Hidden tile %d must start concealed dark", i)
			}
			if !isTileUnblocked(e.Tiles[:e.TileCount], i, e.GridCols, e.GridRows) && hiddenIdx < 0 {
				hiddenIdx = i
			}
		}
	}
	if hiddenIdx < 0 {
		// Force a controlled blocked Hidden tile for deterministic proof
		e.Tiles[0] = Tile{Col: 1, Row: 1, Color: uint8(e.ColorQueue[2]), Dir: DirRight, Alive: true, Special: SpecialHidden, Revealed: false}
		e.Tiles[1] = Tile{Col: 2, Row: 1, Color: uint8(e.ColorQueue[0]), Dir: DirRight, Alive: true, Special: SpecialNone}
		hiddenIdx = 0
	}
	hidCol := e.Tiles[hiddenIdx].Color
	if isTileUnblocked(e.Tiles[:e.TileCount], hiddenIdx, e.GridCols, e.GridRows) {
		t.Fatalf("expected chosen Hidden tile %d to be blocked", hiddenIdx)
	}
	// Make hidCol active now -> even though hiddenIdx is STILL blocked, it MUST reveal immediately without wiggling!
	prevEvents := e.HiddenRevealEvents
	e.Active[0] = int(hidCol)
	e.Remain[hidCol] = 3
	e.updateSpecialStates(false)
	if !e.Tiles[hiddenIdx].Revealed {
		t.Fatalf("blocked Hidden tile %d (color %d) MUST reveal immediately once its color becomes active!", hiddenIdx, hidCol)
	}
	if e.HiddenRevealEvents <= prevEvents {
		t.Fatalf("expected HiddenRevealEvents to increment on reveal")
	}
	if e.Tiles[hiddenIdx].JiggleT != 0 || e.Tiles[hiddenIdx].JiggleDelay != 0 {
		t.Fatalf("revealed Hidden tile %d must NOT wiggle (JiggleT=%v Delay=%v)", hiddenIdx, e.Tiles[hiddenIdx].JiggleT, e.Tiles[hiddenIdx].JiggleDelay)
	}
	// Even after reveal, triggerColorJiggle and TriggerRandomActiveWiggle must NEVER wiggle that Hidden pearl!
	e.triggerColorJiggle(hidCol, 0)
	if e.Tiles[hiddenIdx].JiggleT != 0 {
		t.Fatalf("triggerColorJiggle must NEVER wiggle revealed Hidden tile %d", hiddenIdx)
	}
	for r := 0; r < 64; r++ {
		if pick := e.TriggerRandomActiveWiggle(); pick == hiddenIdx {
			t.Fatalf("TriggerRandomActiveWiggle must NEVER wiggle revealed Hidden tile %d", hiddenIdx)
		}
	}
}

func TestHardcoreTier11ChallengeAndDenseSpecials(t *testing.T) {
	var e Engine
	for ch := 0; ch < NumChapters; ch++ {
		for pos := 50; pos < LevelsPerChapter; pos++ {
			lvlIdx := ch*LevelsPerChapter + pos
			art := CuratedArtworks[lvlIdx]
			e.LoadCuratedLevel(lvlIdx)
			tiles := e.Tiles[:e.TileCount]
			bb := buildBoardBitboards(tiles)
			st := solverState{
				aliveMask: fullMask(e.TileCount),
				remain:    e.Remain,
				active:    e.Active,
				queue:     e.ColorQueue,
				queueLen:  e.QueueLen,
				queuePos:  e.QueuePos,
			}
			starLimit := ThreeStarTrayLimit(e.HoopCount)

			// Verify naive 1-ply human play is genuinely challenged (fails or misses 3★ on >= 5/12 trials)!
			miss3 := 0
			for trial := 0; trial < 12; trial++ {
				won, tUses := simGreedyHardcoreBB(tiles, &bb, st, art.Seed^uint32(trial*97+17))
				if !won || tUses > starLimit {
					miss3++
				}
			}
			if miss3 < 5 {
				t.Fatalf("hardcore level %d (%s): too easy for naive 1-ply bot (miss3=%d/12)", lvlIdx, art.Name, miss3)
			}
		}
	}
}

func TestDirectionalRowAndColumnClearFeedback(t *testing.T) {
	var e Engine
	e.LoadCuratedLevel(0)
	e.GridCols = 4
	e.GridRows = 4
	e.CellPitch = 0.72
	e.Phase = PhasePlaying
	e.AutoQueueLen = 0
	e.TrayLen = 0
	e.LineClearEvents = 0
	e.LineClearT = 0
	e.RowInitialCount = [8]uint8{}
	e.ColInitialCount = [8]uint8{}
	for c := 0; c < NumColors; c++ {
		e.Remain[c] = 0
		e.ColorGlowT[c] = 0
	}
	e.Remain[0] = 3
	e.Remain[1] = 2
	e.Remain[2] = 3
	e.ColorQueue = [NumColors]uint8{0, 1, 2}
	e.QueueLen = 3
	e.QueuePos = 2
	e.Active = [ActiveSlots]int{0, 2}
	e.HoopCount = 8
	for i := 0; i < 8; i++ {
		c := uint8(0)
		if i >= 3 && i < 5 {
			c = 1
		} else if i >= 5 {
			c = 2
		}
		e.HoopPearls[i] = HoopPearl{Color: c, Claimed: false, Stitched: false}
	}

	// Board layout:
	// Row 0 (2 tiles): (1,0) green Left (LAST of row 0), (2,0) green Right
	// Row 1 (2 tiles): (0,1) ruby Right (LAST of row 1), (3,1) ruby Right
	// Row 2 (1 tile — sculpted tip!): (2,2) cobalt Left -> MUST NOT fire Row Clear!
	// Col 3 (3 tiles total across rows 1,2,3 -> let's use Col 0 for Column Up & Col 3 for Column Down):
	// Let's keep rows/cols super clean and non-interfering:
	// Tile 0: (2,0) color 2 (Emerald), DirRight
	// Tile 1: (1,0) color 2 (Emerald), DirLeft   -> clearing Tile 0 then Tile 1 clears Row 0 Left with color 2!
	// Tile 2: (3,1) color 0 (Ruby),    DirRight
	// Tile 3: (1,1) color 0 (Ruby),    DirRight  -> clearing Tile 2 then Tile 3 clears Row 1 Right with color 0!
	// Tile 4: (0,2) color 1 (Cobalt),  DirUp     -> perpendicular exit from Row 2 (2 tiles); clearing Tile 5 then Tile 4 clears Col 0? Wait: Col 0 has tiles at (0,2) & (0,3)!
	// Tile 5: (0,3) color 1 (Cobalt),  DirDown   -> clearing Tile 4 then Tile 5 clears Col 0 Down with color 1!
	// Tile 6: (3,3) color 2 (Emerald), DirUp     -> Row 3 has 2 tiles (0,3) & (3,3); Col 3 has 2 tiles (3,1) & (3,3); clearing Tile 2 then Tile 6 clears Col 3 Up!
	// Tile 7: (2,2) color 0 (Ruby),    DirLeft   -> Row 2 starts with 1 tile at col 2? No, (0,2) is also Row 2 -> put solo tip on Row 2? Even simpler: Row 2 has only Tile 7!
	e.TileCount = 7
	e.Tiles[0] = Tile{Col: 2, Row: 0, Color: 2, Dir: DirRight, Alive: true}
	e.Tiles[1] = Tile{Col: 1, Row: 0, Color: 2, Dir: DirLeft, Alive: true}
	e.Tiles[2] = Tile{Col: 3, Row: 1, Color: 0, Dir: DirRight, Alive: true}
	e.Tiles[3] = Tile{Col: 1, Row: 1, Color: 0, Dir: DirRight, Alive: true}
	e.Tiles[4] = Tile{Col: 0, Row: 3, Color: 1, Dir: DirDown, Alive: true}
	e.Tiles[5] = Tile{Col: 0, Row: 2, Color: 1, Dir: DirUp, Alive: true}
	e.Tiles[6] = Tile{Col: 3, Row: 3, Color: 2, Dir: DirUp, Alive: true}
	for i := 0; i < e.TileCount; i++ {
		e.RowInitialCount[e.Tiles[i].Row]++
		e.ColInitialCount[e.Tiles[i].Col]++
	}
	e.syncBuffers()

	// 1. Tap Tile 0 (first of Row 0) -> Row 0 still has Tile 1, so LineClearEvents stays 0
	if !e.TapTile(0) {
		t.Fatalf("expected TapTile(0) to succeed")
	}
	if e.LineClearEvents != 0 {
		t.Fatalf("expected 0 LineClearEvents when row still has tiles, got %d", e.LineClearEvents)
	}

	// 2. Tap Tile 1 (last of Row 0, Green=2, exiting Left) -> MUST fire Row Clear Left with color 2!
	if !e.TapTile(1) {
		t.Fatalf("expected TapTile(1) to succeed")
	}
	if e.LineClearEvents != 1 || e.LineClearKind != LineClearRow || e.LineClearDir != DirLeft || e.LineClearColor != 2 {
		t.Fatalf("expected Row Clear Left color=2, got events=%d kind=%d dir=%d color=%d",
			e.LineClearEvents, e.LineClearKind, e.LineClearDir, e.LineClearColor)
	}
	if !(e.LineClearStartX > e.LineClearEndX) {
		t.Fatalf("expected Left travel order StartX > EndX, got start=%v end=%v", e.LineClearStartX, e.LineClearEndX)
	}
	if e.State[68] != 1 || e.State[69] != float32(LineClearRow) || e.State[70] != float32(DirLeft) || e.State[71] != 2 {
		t.Fatalf("unexpected State[68..71]: %v %v %v %v", e.State[68], e.State[69], e.State[70], e.State[71])
	}
	if !e.IsAnimating() {
		t.Fatalf("expected IsAnimating()=true while LineClearT > 0.005")
	}
	// Verify flying pearl packs FlyingLineClearBit (16) in GPU props.w
	foundLineClearFly := false
	for i := 0; i < MaxFlying; i++ {
		bits := uint32(e.Scene[SceneFlyingOffset+i*8+7])
		if e.Scene[SceneFlyingOffset+i*8+5] > 0.5 && (bits&uint32(FlyingLineClearBit)) != 0 {
			foundLineClearFly = true
			break
		}
	}
	if !foundLineClearFly {
		t.Fatalf("expected active flying pearl to expose FlyingLineClearBit (16) in GPU scene buffer")
	}

	// 3. Undo must cleanly reset active LineClearT
	if !e.Undo() {
		t.Fatalf("expected Undo() to succeed")
	}
	if e.LineClearT != 0 || e.LineClearKind != LineClearNone {
		t.Fatalf("expected Undo() to clear active LineClearT/Kind, got T=%v kind=%d", e.LineClearT, e.LineClearKind)
	}
	// Re-clear Tile 1 and verify smooth decay over ~0.95s
	if !e.TapTile(1) {
		t.Fatalf("expected re-TapTile(1) to succeed")
	}
	for s := 0; s < 60; s++ {
		e.Step(FixedDT)
	}
	if e.LineClearT != 0 {
		t.Fatalf("expected LineClearT to decay to 0 after 1.0s, got %v", e.LineClearT)
	}

	// 4. Tap Tile 2 then Tile 3 (last of Row 1, Ruby=0, exiting Right) -> Row Clear Right with StartX < EndX!
	if !e.TapTile(2) || !e.TapTile(3) {
		t.Fatalf("expected Row 1 tiles to clear")
	}
	if e.LineClearKind != LineClearRow || e.LineClearDir != DirRight || e.LineClearColor != 0 || !(e.LineClearStartX < e.LineClearEndX) {
		t.Fatalf("expected Row Clear Right color=0 with StartX < EndX, got kind=%d dir=%d color=%d start=%v end=%v",
			e.LineClearKind, e.LineClearDir, e.LineClearColor, e.LineClearStartX, e.LineClearEndX)
	}

	// 5. Row 2 has only 1 tile (Tile 5 at (0,2), DirUp). Clearing Tile 5 leaves Tile 4 at (0,3) so Col 0 is NOT empty yet.
	// Clearing Tile 4 next (last of Col 0, Cobalt=1, exiting Down) -> MUST fire Column Clear Down with StartZ < EndZ!
	eventsBeforeCol := e.LineClearEvents
	if !e.TapTile(5) {
		t.Fatalf("expected TapTile(5) to succeed")
	}
	if e.LineClearEvents != eventsBeforeCol {
		t.Fatalf("expected 1-pearl Row 2 with DirUp NOT to fire LineClear, got %d vs %d", e.LineClearEvents, eventsBeforeCol)
	}
	if !e.TapTile(4) {
		t.Fatalf("expected TapTile(4) to succeed")
	}
	if e.LineClearEvents != eventsBeforeCol+1 || e.LineClearKind != LineClearCol || e.LineClearDir != DirDown || e.LineClearColor != 1 || !(e.LineClearStartZ < e.LineClearEndZ) {
		t.Fatalf("expected Column Clear Down color=1 with StartZ < EndZ, got events=%d kind=%d dir=%d color=%d startZ=%v endZ=%v",
			e.LineClearEvents, e.LineClearKind, e.LineClearDir, e.LineClearColor, e.LineClearStartZ, e.LineClearEndZ)
	}

	// 6. Tap Tile 6 (last of Col 3, Emerald=2, exiting Up) -> MUST fire Column Clear Up with StartZ > EndZ!
	eventsBeforeUp := e.LineClearEvents
	if !e.TapTile(6) {
		t.Fatalf("expected TapTile(6) to succeed")
	}
	if e.LineClearEvents != eventsBeforeUp+1 || e.LineClearKind != LineClearCol || e.LineClearDir != DirUp || e.LineClearColor != 2 || !(e.LineClearStartZ > e.LineClearEndZ) {
		t.Fatalf("expected Column Clear Up color=2 with StartZ > EndZ, got events=%d kind=%d dir=%d color=%d startZ=%v endZ=%v",
			e.LineClearEvents, e.LineClearKind, e.LineClearDir, e.LineClearColor, e.LineClearStartZ, e.LineClearEndZ)
	}
}

func TestChristmasAdvent24LevelsProgressionAndThreeStar(t *testing.T) {
	if len(SeasonalEvents) < 1 || SeasonalEvents[0].ID != "christmas" {
		t.Fatalf("expected SeasonalEvents[0] to be christmas")
	}
	ev := SeasonalEvents[0]
	if ev.ActiveMonth != 12 || ev.Theme != ThemeChristmas || len(ev.Artworks) != ChristmasEventDays {
		t.Fatalf("unexpected christmas event metadata: month=%d theme=%d count=%d", ev.ActiveMonth, ev.Theme, len(ev.Artworks))
	}

	var e Engine
	for dayIdx, art := range ev.Artworks {
		if art.ID != dayIdx+1 || art.Theme != ThemeChristmas {
			t.Fatalf("day %d: unexpected id=%d theme=%d", dayIdx+1, art.ID, art.Theme)
		}
		if !e.LoadEventLevel(0, dayIdx) {
			t.Fatalf("LoadEventLevel(0, %d) failed", dayIdx)
		}
		if e.Mode != 4 || e.ThemeIndex != ThemeChristmas {
			t.Fatalf("day %d: expected Mode=4 and ThemeIndex=%d, got mode=%d theme=%d", dayIdx+1, ThemeChristmas, e.Mode, e.ThemeIndex)
		}

		// Verify gradual special pearl progression:
		// Day 1 has zero blockers & zero specials; Day 2 introduces Hearts; Day 9 Rainbows; Day 13 Hidden; Day 17 Locked; Day 24 full 8x8!
		if dayIdx == 0 && (!art.NoBlockers || art.MaxHearts != 0 || art.MaxRainbows != 0 || art.MaxHidden != 0 || art.MaxLocked != 0) {
			t.Fatalf("day 1 should be pure zero-blocker warm-up")
		}
		if dayIdx == 1 && art.MaxHearts == 0 {
			t.Fatalf("day 2 should introduce Heart pearls")
		}
		if dayIdx == 8 && art.MaxRainbows == 0 {
			t.Fatalf("day 9 should introduce Rainbow pearls")
		}
		if dayIdx == 12 && art.MaxHidden == 0 {
			t.Fatalf("day 13 should introduce Hidden pearls")
		}
		if dayIdx == 16 && art.MaxLocked == 0 {
			t.Fatalf("day 17 should introduce Locked pearls")
		}
		if dayIdx == 23 && (art.Cols != 8 || art.Rows != 8 || art.Difficulty < 10) {
			t.Fatalf("day 24 should be an 8x8 grand finale (got %dx%d diff=%d)", art.Cols, art.Rows, art.Difficulty)
		}

		// Mathematically verify 100% 3-star achievability on EVERY Advent day!
		st := solverState{
			aliveMask: fullMask(e.TileCount),
			remain:    e.Remain,
			active:    e.Active,
			queue:     e.ColorQueue,
			queueLen:  e.QueueLen,
			queuePos:  e.QueuePos,
		}
		starLimit := ThreeStarTrayLimit(e.HoopCount)
		if ok, mv := solveWithTrayBudget(e.Tiles[:e.TileCount], e.GridCols, e.GridRows, st, starLimit, 20000); !ok || mv < 0 {
			t.Fatalf("christmas advent day %d (%s, %dx%d, diff=%d) failed 3-star budget (%d) verification",
				dayIdx+1, art.Name, art.Cols, art.Rows, art.Difficulty, starLimit)
		}
	}

	// Verify Reset() cleanly reloads the active seasonal event level instead of falling back to curated level 0!
	e.LoadEventLevel(0, 5)
	e.TapTile(0)
	e.Reset()
	if e.Mode != 4 || e.LevelIndex != 5 || e.ThemeIndex != ThemeChristmas {
		t.Fatalf("expected Reset() to preserve seasonal event day 6, got mode=%d idx=%d theme=%d", e.Mode, e.LevelIndex, e.ThemeIndex)
	}
	t.Logf("All 24 Winter Advent Christmas levels mathematically verified 100%% 3-STAR achievable!")
}

func TestScoreBasedStarThresholdsAndTelemetry(t *testing.T) {
	var e Engine
	e.LoadCuratedLevel(2) // Dewdrop Ring (5x5, 19 pearls)
	if e.DirectPerfectScore == 0 || e.Star2Threshold == 0 || e.Star3Threshold == 0 {
		t.Fatalf("expected non-zero star thresholds, got direct=%d s2=%d s3=%d",
			e.DirectPerfectScore, e.Star2Threshold, e.Star3Threshold)
	}
	if !(e.Star2Threshold < e.Star3Threshold && e.Star3Threshold < e.DirectPerfectScore) {
		t.Fatalf("expected 0 < Star2 (%d) < Star3 (%d) < DirectPerfect (%d)",
			e.Star2Threshold, e.Star3Threshold, e.DirectPerfectScore)
	}
	if uint32(e.State[74]) != e.Star2Threshold || uint32(e.State[75]) != e.Star3Threshold || uint32(e.State[76]) != e.DirectPerfectScore {
		t.Fatalf("telemetry State[74..76] mismatch: got [%v,%v,%v] want [%d,%d,%d]",
			e.State[74], e.State[75], e.State[76], e.Star2Threshold, e.Star3Threshold, e.DirectPerfectScore)
	}

	// Simulate completing with score < Star2Threshold -> 1 star (with TrayUses/UndoUsed > 0 so completion bonuses don't apply)
	e.TrayUses = 1
	e.UndoUsed = 1
	e.Score = e.Star2Threshold - 50
	for i := 0; i < e.HoopCount; i++ {
		e.HoopPearls[i].Claimed = true
	}
	e.Phase = PhasePlaying
	e.updatePhase()
	if e.Stars != 1 {
		t.Fatalf("expected 1 star for score %d < Star2 (%d), got %d", e.Score, e.Star2Threshold, e.Stars)
	}

	// Simulate completing with Star2Threshold <= score < Star3Threshold -> 2 stars
	e.LoadCuratedLevel(2)
	e.TrayUses = 1
	e.UndoUsed = 1
	e.Score = e.Star2Threshold
	for i := 0; i < e.HoopCount; i++ {
		e.HoopPearls[i].Claimed = true
	}
	e.Phase = PhasePlaying
	e.updatePhase()
	if e.Stars != 2 {
		t.Fatalf("expected 2 stars for score %d == Star2 (%d), got %d", e.Score, e.Star2Threshold, e.Stars)
	}

	// Simulate completing with score >= Star3Threshold -> 3 stars (even if tray/undo were used!)
	e.LoadCuratedLevel(2)
	e.TrayUses = 8
	e.UndoUsed = 2
	e.Score = e.Star3Threshold
	for i := 0; i < e.HoopCount; i++ {
		e.HoopPearls[i].Claimed = true
	}
	e.Phase = PhasePlaying
	e.updatePhase()
	if e.Stars != 3 {
		t.Fatalf("expected 3 stars for score %d >= Star3 (%d), got %d", e.Score, e.Star3Threshold, e.Stars)
	}
}

// isUnblockedBB is the ray-only bitboard check, kept as a test oracle against isUnblockedMask.
func isUnblockedBB(bb *boardBitboards, mask uint64, idx int) bool {
	return (mask&(uint64(1)<<uint(idx))) != 0 && (mask&bb.rayMask[idx]) == 0
}

// The hint glow pulses briefly, then settles to a steady highlight so the frame loop can idle at 0 FPS.
func TestHintGlowSettlesSoRendererCanIdle(t *testing.T) {
	var e Engine
	e.LoadCuratedLevel(2)
	for i := 0; i < 360; i++ { // let the start spotlight and load wiggles finish
		e.Step(FixedDT)
	}
	if e.IsAnimating() {
		t.Fatalf("expected idle board before hint")
	}

	hIdx := e.ComputeHint()
	if hIdx < 0 {
		t.Fatalf("expected a valid hint, got %d", hIdx)
	}
	e.Step(FixedDT)
	if !e.IsAnimating() || e.Scene[59] <= 0.9 {
		t.Fatalf("expected hint pulse to animate right after the hint (scene59=%v)", e.Scene[59])
	}

	for i := 0; i < 300; i++ { // 5s
		e.Step(FixedDT)
	}
	if e.HintTileIdx != hIdx {
		t.Fatalf("hint highlight must stay on tile %d after the pulse settles, got %d", hIdx, e.HintTileIdx)
	}
	if e.Scene[59] != 0 {
		t.Fatalf("expected settled hint pulse weight 0, got %v", e.Scene[59])
	}
	if e.IsAnimating() {
		t.Fatalf("expected IsAnimating()=false once the hint pulse settles (battery idle)")
	}
}

// The shader finds board tiles through the cell -> tile lookup, so it must agree with every tile's Col/Row.
func TestSceneCellLookupMatchesTiles(t *testing.T) {
	for _, lvl := range []int{0, 2, 49, 57} {
		var e Engine
		e.LoadCuratedLevel(lvl)
		e.Step(FixedDT)
		seen := 0
		for cell := 0; cell < SceneCellLUTFloats; cell++ {
			v := int(e.Scene[SceneCellLUTOffset+cell])
			if v == 0 {
				continue
			}
			idx := v - 1
			if idx >= e.TileCount {
				t.Fatalf("level %d: cell %d points at tile %d >= TileCount %d", lvl, cell, idx, e.TileCount)
			}
			if got := e.Tiles[idx].Row*e.GridCols + e.Tiles[idx].Col; got != cell {
				t.Fatalf("level %d: cell %d maps to tile %d at cell %d", lvl, cell, idx, got)
			}
			seen++
		}
		if seen != e.TileCount {
			t.Fatalf("level %d: lookup holds %d tiles, want %d", lvl, seen, e.TileCount)
		}
	}
}
