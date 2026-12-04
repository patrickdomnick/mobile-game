//go:build !tinygo

package sim

import (
	"math"
	"math/bits"
)

// AIPlayerProfile defines one persistent leaderboard AI player with a distinct
// natural handle, pearl avatar color, personality, and solving strategy.
type AIPlayerProfile struct {
	UserID         string
	DisplayName    string
	AvatarColor    string
	Personality    string
	Strategy       string
	AllowThreeStar bool
	TargetRatioMin float64
	TargetRatioMax float64
}

// AIRunResult captures one complete, unmodified sim.Engine playthrough by an AI player.
type AIRunResult struct {
	BoardKey  string
	UserID    string
	Score     uint32
	Stars     int
	MaxStreak int
	CleanPct  int
	TrayUses  int
	HintsUsed int
	UndoUsed  int
	RefScore  uint32
	RefRatio  float64
	Completed bool
}

// AIPlayerProfiles lists the 5 renamed AI leaderboard competitors ordered from
// mid 3-star (#1 Linnea M.) through tiered 2-star (#2 Henrik_K, #3 Yumi.S,
// #4 Mateo_R) down to always-1-star Hint Learner just short of 2-star (#5 Pippin).
// Target ratios are relative to DirectPerfectScore (40% = 2*, 60% = 3*).
var AIPlayerProfiles = []AIPlayerProfile{
	{
		UserID:         "ai-player-01",
		DisplayName:    "Linnea M.",
		AvatarColor:    "#e8245a",
		Personality:    "Ruby Silk Weaver",
		Strategy:       "Direct-first Heart-aware 3-star weaver targeting mid 3-star (~76%-86% of DirectPerfectScore)",
		AllowThreeStar: true,
		TargetRatioMin: 0.72,
		TargetRatioMax: 0.88,
	},
	{
		UserID:         "ai-player-02",
		DisplayName:    "Henrik_K",
		AvatarColor:    "#1fd1eb",
		Personality:    "Steady Stitcher",
		Strategy:       "Single-color tunnel focus with paced tray drops in upper 2-star range (~53%-59.5%)",
		AllowThreeStar: false,
		TargetRatioMin: 0.53,
		TargetRatioMax: 0.595,
	},
	{
		UserID:         "ai-player-03",
		DisplayName:    "Yumi.S",
		AvatarColor:    "#ffd026",
		Personality:    "Rim Sweeper",
		Strategy:       "Peels outermost grid perimeter first into mid 2-star range (~47%-53%)",
		AllowThreeStar: false,
		TargetRatioMin: 0.47,
		TargetRatioMax: 0.53,
	},
	{
		UserID:         "ai-player-04",
		DisplayName:    "Mateo_R",
		AvatarColor:    "#2ad474",
		Personality:    "Heart Chaser",
		Strategy:       "Chases Hearts and specials early into lower 2-star range (~41%-46.5%)",
		AllowThreeStar: false,
		TargetRatioMin: 0.41,
		TargetRatioMax: 0.465,
	},
	{
		UserID:         "ai-player-05",
		DisplayName:    "Pippin",
		AvatarColor:    "#f5c233",
		Personality:    "Hint Learner",
		Strategy:       "Hint-reliant learner dropping cautious tray Detours just short of 2-star (always 1-star)",
		AllowThreeStar: false,
		TargetRatioMin: 0.30,
		TargetRatioMax: 0.399,
	},
}

// PippinTwoStarTolerance is the accepted v4.0.0 deviation for the Hint Learner: on tiny boards whose fixed completion
// bonuses alone approach the 2-star threshold, his real run may land at most this many points above it (2 stars).
// He still never reaches 3 stars and always ranks strictly last.
const PippinTwoStarTolerance = 500

func boardHash(boardKey string, salt uint32) uint32 {
	h := uint32(0x811C9DC5) ^ salt
	for i := 0; i < len(boardKey); i++ {
		h ^= uint32(boardKey[i])
		h *= 0x01000193
	}
	if h == 0 {
		h = 0x9E3779B9
	}
	return h
}

func engineSolverState(e *Engine) solverState {
	var aliveMask uint64
	for i := 0; i < e.TileCount; i++ {
		if e.Tiles[i].Alive {
			aliveMask |= uint64(1) << uint(i)
		}
	}
	return solverState{
		aliveMask: aliveMask,
		tray:      e.Tray,
		trayLen:   e.TrayLen,
		trayUses:  e.TrayUses,
		remain:    e.Remain,
		active:    e.Active,
		queue:     e.ColorQueue,
		queueLen:  e.QueueLen,
		queuePos:  e.QueuePos,
	}
}

func collectPlayableMoves(e *Engine, bb *boardBitboards, st *solverState) (direct []int, tray []int) {
	m := st.aliveMask
	for m != 0 {
		i := bits.TrailingZeros64(m)
		m &= m - 1
		if !isPlayableBB(e.Tiles[:e.TileCount], bb, st.aliveMask, i) {
			continue
		}
		isRain := e.Tiles[i].Special == SpecialRainbow
		if isRain || st.isActiveColor(e.Tiles[i].Color) {
			direct = append(direct, i)
		} else if e.TrayLen < TrayCapacity {
			tray = append(tray, i)
		}
	}
	return direct, tray
}

func canSolveFromEngine(e *Engine, bb *boardBitboards, maxTrayUses int, budget int) (bool, int) {
	st := engineSolverState(e)
	ok, mv, _ := solveWithTrayBudgetBB(e.Tiles[:e.TileCount], bb, st, maxTrayUses, budget)
	return ok, mv
}

func canStillWinAfterTap(e *Engine, bb *boardBitboards, idx int, maxTrayUses int, budget int) bool {
	st := engineSolverState(e)
	isRain := e.Tiles[idx].Special == SpecialRainbow
	if !st.applyTap(idx, e.Tiles[idx].Color, isRain) {
		return false
	}
	if maxTrayUses >= 0 && st.trayUses > maxTrayUses {
		return false
	}
	if st.trayLen >= TrayCapacity && countPlayableDirectMovesBB(e.Tiles[:e.TileCount], bb, &st) == 0 {
		return false
	}
	ok, _, _ := solveWithTrayBudgetBB(e.Tiles[:e.TileCount], bb, st, maxTrayUses, budget)
	return ok
}

func pickFirstVerified(
	e *Engine,
	bb *boardBitboards,
	cands []int,
	maxTrayUses int,
	budget int,
	scoreFn func(idx int) int,
) int {
	return pickFirstVerifiedLimit(e, bb, cands, maxTrayUses, budget, 5, scoreFn)
}

// pickFirstVerifiedLimit ranks candidates descending by scoreFn and returns the FIRST one
// confirmed solvable within maxTrayUses, checking up to maxCheck candidates.
func pickFirstVerifiedLimit(
	e *Engine,
	bb *boardBitboards,
	cands []int,
	maxTrayUses int,
	budget int,
	maxCheckLimit int,
	scoreFn func(idx int) int,
) int {
	if len(cands) == 0 {
		return -1
	}
	type scored struct {
		idx int
		sc  int
	}
	arr := make([]scored, len(cands))
	for i, idx := range cands {
		arr[i] = scored{idx: idx, sc: scoreFn(idx)}
	}
	// Insertion sort descending (len <= 30)
	for i := 1; i < len(arr); i++ {
		cur := arr[i]
		j := i - 1
		for j >= 0 && arr[j].sc < cur.sc {
			arr[j+1] = arr[j]
			j--
		}
		arr[j+1] = cur
	}
	maxCheck := len(arr)
	if maxCheckLimit > 0 && maxCheck > maxCheckLimit {
		maxCheck = maxCheckLimit
	}
	fastBudget := budget / 3
	if fastBudget < 700 {
		fastBudget = 700
	}
	for _, item := range arr[:maxCheck] {
		if canStillWinAfterTap(e, bb, item.idx, maxTrayUses, fastBudget) {
			return item.idx
		}
	}
	for _, item := range arr[:maxCheck] {
		if canStillWinAfterTap(e, bb, item.idx, maxTrayUses, budget) {
			return item.idx
		}
	}
	return -1
}

// pickMinExtraTray steps cumulative tray limits from startTray up to maxTray so 3* AIs find
// a solvable path at the lowest cumulative tray cost instead of prematurely jumping to maxTray.
func pickMinExtraTray(
	e *Engine,
	bb *boardBitboards,
	cands []int,
	startTray int,
	maxTray int,
	scoreFn func(idx int) int,
) int {
	if len(cands) == 0 || startTray > maxTray {
		return -1
	}
	for limit := startTray; limit <= maxTray; limit++ {
		b := 1800
		if limit == maxTray {
			b = 4000
		}
		if mv := pickFirstVerified(e, bb, cands, limit, b, scoreFn); mv >= 0 {
			return mv
		}
	}
	return -1
}

func initBaseBoard(art ArtworkDef) (Engine, boardBitboards) {
	var base Engine
	base.SetTimeOfDayHours(12.5)
	base.LoadCustomLevelWithArt(art)
	bb := buildBoardBitboards(base.Tiles[:base.TileCount])
	return base, bb
}

// ComputeDirectPerfectScore computes each board's exact direct-play ceiling
// (no tray uses, no undos/hints, unbroken streak, all colors/layers/specials) matching sim/gameplay.go.
func ComputeDirectPerfectScore(art ArtworkDef) uint32 {
	base, _ := initBaseBoard(art)
	return computeDirectPerfectScoreFromBase(&base)
}

func computeDirectPerfectScoreFromBase(base *Engine) uint32 {
	if base.DirectPerfectScore > 0 {
		return base.DirectPerfectScore
	}
	return base.computeDirectPerfectScore()
}

// ComputeOptimalRefScore returns ComputeDirectPerfectScore for backward compatibility.
func ComputeOptimalRefScore(art ArtworkDef) uint32 {
	return ComputeDirectPerfectScore(art)
}

// LoadCustomLevelWithArt initializes an Engine directly from an ArtworkDef (used by offline Go simulators).
func (e *Engine) LoadCustomLevelWithArt(art ArtworkDef) {
	e.ensureTuningDefaults()
	if e.TimeOfDayHours <= 0 {
		e.TimeOfDayHours = 12.5
	}
	e.LevelIndex = art.ID
	e.Mode = 0
	e.LastSeed = art.Seed
	e.hasCustomLevel = true
	e.lastCustomArt = art
	e.loadArtwork(art)
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}

func edgeDistScore(e *Engine, idx int) int {
	t := e.Tiles[idx]
	dc := t.Col
	if e.GridCols-1-t.Col < dc {
		dc = e.GridCols - 1 - t.Col
	}
	dr := t.Row
	if e.GridRows-1-t.Row < dr {
		dr = e.GridRows - 1 - t.Row
	}
	return (4 - minInt(dc, dr)) * 20
}

func specialProximityScore(e *Engine, bb *boardBitboards, st *solverState, idx int) int {
	sc := 0
	if e.Tiles[idx].IsHeart || e.Tiles[idx].Special == SpecialHeart {
		sc += 180
	}
	if e.Tiles[idx].Special == SpecialRainbow {
		sc += 110
	}
	if e.Tiles[idx].Special == SpecialLocked {
		sc += 95
	}
	nextMask := st.aliveMask &^ (uint64(1) << uint(idx))
	rev := bb.revRay[idx] & nextMask
	for rev != 0 {
		j := bits.TrailingZeros64(rev)
		rev &= rev - 1
		if e.Tiles[j].IsHeart || e.Tiles[j].Special == SpecialHeart {
			sc += 90
		}
		if e.Tiles[j].Special == SpecialRainbow || e.Tiles[j].Special == SpecialLocked {
			sc += 65
		}
	}
	adj := bb.adjMask[idx] & nextMask
	for adj != 0 {
		j := bits.TrailingZeros64(adj)
		adj &= adj - 1
		if e.Tiles[j].Special == SpecialLocked && !e.Tiles[j].Unlocked {
			sc += 120
		}
	}
	return sc
}

// activeColorDelayPenalty discourages finishing an active color while we still need more tray drops,
// preventing premature activation of the 3rd color on 3-color boards.
func activeColorDelayPenalty(e *Engine, idx int, needMoreTray bool) int {
	if !needMoreTray {
		return 0
	}
	if e.Tiles[idx].Special == SpecialRainbow {
		rc := e.pickRainbowTargetColor()
		if rc >= 0 && e.Remain[rc] <= 1 {
			return -2000
		}
		return -250
	}
	c := int(e.Tiles[idx].Color)
	if c >= 0 && c < NumColors && e.Remain[c] <= 1 {
		return -2000
	}
	return 0
}

func remainingPearls(e *Engine) int {
	rem := 0
	for c := 0; c < NumColors; c++ {
		rem += e.Remain[c]
	}
	return rem
}

func countNonActiveBoardTiles(e *Engine) int {
	cnt := 0
	for i := 0; i < e.TileCount; i++ {
		t := e.Tiles[i]
		if !t.Alive || t.Special == SpecialRainbow {
			continue
		}
		if !e.isActiveColor(t.Color) {
			cnt++
		}
	}
	return cnt
}

// simulateSingleAttempt executes one complete, unmodified sim.Engine playthrough for a given profile and attempt salt.
// When targetBelow > 0, the AI performs legal Undo+ComputeHint fumbles before the final pearl if needed
// so its real Engine score finishes strictly below targetBelow (enforcing ceiling & star-tier monotonicity).
func simulateSingleAttempt(
	base *Engine,
	bb *boardBitboards,
	art ArtworkDef,
	boardKey string,
	profile AIPlayerProfile,
	refScore uint32,
	attempt int,
	targetBelow uint32,
	forceTwoStar bool,
	claraVariant int,
) AIRunResult {
	e := *base
	e.undoStack = nil
	rng := newPRNG(boardHash(boardKey, uint32(attempt*131+claraVariant*997+17)) ^ uint32(len(profile.UserID)*7919))
	starLimit := ThreeStarTrayLimit(e.HoopCount)
	twoStarLimit := maxInt(starLimit+1, e.HoopCount/3)

	// Per-personality target tray budget & score shaping for score-based stars (40% = 2*, 60% = 3*)
	desiredTrayMin := 1
	desiredTrayMax := starLimit
	switch profile.UserID {
	case "ai-player-01": // Linnea M. — mid 3* weaver (~76%-86% of DirectPerfectScore, never 0-tray max)
		desiredTrayMin = 1
		if attempt == 1 {
			desiredTrayMin = maxInt(1, starLimit/2)
		} else if attempt >= 2 {
			desiredTrayMin = maxInt(1, starLimit)
		}
		desiredTrayMax = maxInt(desiredTrayMin, starLimit+attempt/3)
	case "ai-player-02": // Henrik_K — upper 2* (~53%-59.5%)
		desiredTrayMin = minInt(twoStarLimit, maxInt(1, starLimit+attempt))
		desiredTrayMax = maxInt(desiredTrayMin, twoStarLimit+1)
	case "ai-player-03": // Yumi.S — mid 2* (~47%-53%)
		desiredTrayMin = minInt(twoStarLimit+1, starLimit+1+attempt)
		desiredTrayMax = maxInt(desiredTrayMin, twoStarLimit+2)
	case "ai-player-04": // Mateo_R — lower 2* (~41%-46.5%)
		desiredTrayMin = minInt(twoStarLimit+2, starLimit+1+attempt)
		desiredTrayMax = maxInt(desiredTrayMin, twoStarLimit+3)
	case "ai-player-05": // Pippin — just short of 2* (always 1*, < Star2Threshold, HintsUsed >= 1)
		desiredTrayMin = twoStarLimit + 1 + attempt
		desiredTrayMax = e.HoopCount
	}

	undoCap := 0
	targetHints := 0
	switch profile.UserID {
	case "ai-player-01":
		if attempt >= 3 {
			undoCap = 2 + attempt*2
		}
	case "ai-player-02":
		undoCap = attempt * 2
	case "ai-player-03":
		undoCap = attempt * 2
		if attempt >= 2 {
			targetHints = 1
		}
	case "ai-player-04":
		undoCap = attempt * 2
		if attempt >= 2 {
			targetHints = 1 + (attempt-1)/2
		}
	case "ai-player-05":
		undoCap = 4 + attempt*3
		targetHints = maxInt(4, e.HoopCount/3)
	}

	streakCap := 99
	switch profile.UserID {
	case "ai-player-01":
		switch attempt {
		case 0:
			streakCap = 99
		case 1:
			streakCap = 12
		case 2:
			streakCap = 9
		case 3:
			streakCap = 6
		default:
			streakCap = 4
		}
	case "ai-player-02":
		streakCap = maxInt(4, 10-attempt*2)
	case "ai-player-03":
		streakCap = maxInt(3, 7-attempt)
	case "ai-player-04":
		streakCap = maxInt(3, 6-attempt)
	case "ai-player-05":
		streakCap = maxInt(2, 3-attempt/2)
	}

	if !profile.AllowThreeStar && e.QueueLen == 3 {
		maxPossible := countNonActiveBoardTiles(&e)
		if desiredTrayMin > maxPossible {
			desiredTrayMin = maxPossible
		}
	}

	rescueLoops := 0
	lastUndoStep := -10
	// ops records every real tap/undo so the attempt can be replayed exactly with extra Hint penalties.
	var ops []aiReplayOp
	doHint := func() int {
		mv := e.ComputeHint()
		ops = append(ops, aiReplayOp{hint: true})
		return mv
	}
	doUndo := func() bool {
		ok := e.Undo()
		if ok {
			ops = append(ops, aiReplayOp{undo: true})
		}
		return ok
	}
	for step := 0; step < 360 && e.Phase != PhaseComplete; step++ {
		if e.Phase == PhaseTrayFull {
			if len(e.undoStack) > 0 && rescueLoops < 24 {
				doUndo()
				rescueLoops++
				continue
			}
			break
		}

		st := engineSolverState(&e)
		direct, tray := collectPlayableMoves(&e, bb, &st)

		if len(direct) == 0 && len(tray) == 0 {
			if len(e.undoStack) > 0 && rescueLoops < 24 {
				doUndo()
				rescueLoops++
				continue
			}
			break
		}

		var chosen = -1
		needMoreTray := e.TrayUses < desiredTrayMin
		rem := remainingPearls(&e)
		pearlsDone := e.HoopCount - rem
		nonActiveLeft := countNonActiveBoardTiles(&e)
		paceTarget := ((e.TrayUses + 1) * e.HoopCount) / (desiredTrayMin + 1)

		// Break overly long streaks on non-3* profiles via mid-board Undo
		if !profile.AllowThreeStar && undoCap > 0 && e.UndoUsed < undoCap && step-lastUndoStep >= 4 && len(e.undoStack) >= 2 && rem >= 3 && e.Score >= 600 && int(e.Streak) >= streakCap+3 {
			doUndo()
			lastUndoStep = step
			continue
		}
		if profile.UserID == "ai-player-05" && e.HintsUsed == 0 && rem <= 3 {
			mv := doHint()
			if mv >= 0 {
				chosen = mv
			}
		}

		switch profile.UserID {
		case "ai-player-01":
			// Clara V.: Attempt 0 tests up to 6 strictly starLimit-enforced 3* strategy variants
			// (different active-color priorities, Heart affinity & tray ordering) so she finds a
			// high-streak 3* path naturally below 0.88 * DirectPerfectScore on hard 8x8 boards.
			if attempt >= 4 && undoCap > 0 && e.UndoUsed < undoCap && step-lastUndoStep >= 5 && len(e.undoStack) >= 2 && rem >= 4 && e.Score >= 800 && int(e.Streak) >= 6 {
				doUndo()
				lastUndoStep = step
				continue
			}
			budgetTray := desiredTrayMax
			variantBudgetTray := budgetTray
			if attempt == 0 {
				switch claraVariant {
				case 1:
					variantBudgetTray = maxInt(e.TrayUses, starLimit-2)
				case 2:
					variantBudgetTray = maxInt(e.TrayUses, starLimit-3)
				case 3:
					variantBudgetTray = maxInt(e.TrayUses, starLimit-4)
				case 4:
					variantBudgetTray = maxInt(e.TrayUses, starLimit-1)
				}
				if variantBudgetTray > budgetTray {
					variantBudgetTray = budgetTray
				}
			}
			minRemColor := -1
			minRemCnt := 999
			maxRemColor := -1
			maxRemCnt := -1
			for si := 0; si < ActiveSlots; si++ {
				ac := e.Active[si]
				if ac >= 0 && e.Remain[ac] > 0 {
					if e.Remain[ac] < minRemCnt {
						minRemCnt = e.Remain[ac]
						minRemColor = ac
					}
					if e.Remain[ac] > maxRemCnt {
						maxRemCnt = e.Remain[ac]
						maxRemColor = ac
					}
				}
			}

			wantEarlyTray := false
			if attempt == 0 {
				if needMoreTray && len(tray) > 0 && e.TrayLen < TrayCapacity-1 && e.TrayUses == 0 && ((e.HoopCount <= 24 && pearlsDone >= 3) || nonActiveLeft <= 2) {
					wantEarlyTray = true
				}
			} else {
				wantEarlyTray = needMoreTray && len(tray) > 0 && e.TrayLen < TrayCapacity-1 &&
					((pearlsDone >= paceTarget && int(e.Streak) >= streakCap) ||
						nonActiveLeft <= (desiredTrayMin-e.TrayUses)+1)
			}
			if wantEarlyTray {
				chosen = pickFirstVerifiedLimit(&e, bb, tray, budgetTray, 18000, 6, func(idx int) int {
					sc := rng.intn(6) + st.queueDistance(e.Tiles[idx].Color)*10
					if attempt >= 1 {
						sc += 10
					}
					if e.Tiles[idx].IsHeart || e.Tiles[idx].Special == SpecialHeart {
						sc -= 18
					}
					return sc
				})
			}
			if chosen < 0 && len(direct) > 0 {
				claraDirectScore := func(idx int) int {
					t := e.Tiles[idx]
					nextMask := st.aliveMask &^ (uint64(1) << uint(idx))
					revCnt := bits.OnesCount64(bb.revRay[idx] & nextMask)
					isH := t.IsHeart || t.Special == SpecialHeart
					isRain := t.Special == SpecialRainbow
					sc := activeColorDelayPenalty(&e, idx, attempt >= 1 && needMoreTray)

					switch claraVariant {
					case 0:
						sc += rng.intn(8) + revCnt*18
						if attempt == 0 && isH {
							sc += 35
						}
						if isRain {
							sc -= 20
						}
					case 1: // Color-Finish Cascade Builder (finish smallest remaining active color fast)
						sc += rng.intn(6) + revCnt*12
						if !isRain && minRemColor >= 0 && int(t.Color) == minRemColor {
							sc += 110
						}
						if isH {
							sc += 30
						}
						if isRain {
							sc -= 40
						}
					case 2: // Largest-Color + Early Heart + Save Rainbow
						sc += rng.intn(6) + revCnt*14
						if !isRain && maxRemColor >= 0 && int(t.Color) == maxRemColor {
							sc += 80
						}
						if isH {
							sc += 80
						}
						if isRain {
							sc -= 70
						}
					case 3: // Active[0] Tunnel + Pure Unblock
						sc += rng.intn(6) + revCnt*20
						if !isRain && e.Active[0] >= 0 && int(t.Color) == e.Active[0] {
							sc += 90
						}
						if isH {
							sc += 50
						}
						if isRain {
							sc -= 30
						}
					case 4: // Active[1] + Edge-First
						sc += rng.intn(6) + edgeDistScore(&e, idx)
						if !isRain && e.Active[1] >= 0 && int(t.Color) == e.Active[1] {
							sc += 90
						}
						if isH {
							sc += 40
						}
					default: // High-Unblock + Streak-Saver
						sc += rng.intn(6) + revCnt*35
						if !isRain && minRemColor >= 0 && int(t.Color) == minRemColor {
							sc += 60
						}
						if isH {
							sc += 60
						}
						if isRain {
							sc -= 25
						}
					}
					return sc
				}
				chosen = pickFirstVerifiedLimit(&e, bb, direct, variantBudgetTray, 18000, 8, claraDirectScore)
				if chosen < 0 && variantBudgetTray < budgetTray {
					chosen = pickFirstVerifiedLimit(&e, bb, direct, budgetTray, 18000, 8, claraDirectScore)
				}
			}
			if chosen < 0 && len(tray) > 0 {
				nq := st.nextQueuedColor()
				claraTrayScore := func(idx int) int {
					sc := scoreTrayCandidateBB(e.Tiles[:e.TileCount], bb, &st, idx) + rng.intn(4)
					if attempt == 0 && claraVariant > 0 && nq >= 0 && int(e.Tiles[idx].Color) == nq {
						switch claraVariant {
						case 1:
							sc += 140
						case 2:
							sc += 120
						case 3:
							sc += 150
						case 4:
							sc += 100
						default:
							sc += 160
						}
					}
					return sc
				}
				if variantBudgetTray > e.TrayUses {
					chosen = pickFirstVerifiedLimit(&e, bb, tray, variantBudgetTray, 18000, 6, claraTrayScore)
				}
				if chosen < 0 {
					chosen = pickFirstVerifiedLimit(&e, bb, tray, budgetTray, 18000, 6, claraTrayScore)
				}
			}

		case "ai-player-02":
			budgetTray := desiredTrayMax
			if undoCap > 0 && e.UndoUsed < undoCap && step-lastUndoStep >= 5 && len(e.undoStack) >= 2 && rem >= 4 && e.Score >= 800 && int(e.Streak) >= streakCap+3 {
				doUndo()
				lastUndoStep = step
				continue
			}
			wantTrayNow := needMoreTray && len(tray) > 0 && e.TrayLen < TrayCapacity-1 &&
				((pearlsDone >= paceTarget && int(e.Streak) >= streakCap) || pearlsDone >= paceTarget+3 || nonActiveLeft <= (desiredTrayMin-e.TrayUses)+1)
			if wantTrayNow {
				chosen = pickFirstVerified(&e, bb, tray, budgetTray, 3800, func(idx int) int {
					return st.queueDistance(e.Tiles[idx].Color)*10 + rng.intn(8)
				})
			}
			if chosen < 0 && len(direct) > 0 {
				henrikDirectScore := func(idx int) int {
					sc := rng.intn(6) + activeColorDelayPenalty(&e, idx, needMoreTray)
					if e.Active[0] >= 0 && int(e.Tiles[idx].Color) == e.Active[0] && e.Tiles[idx].Special != SpecialRainbow {
						sc += 45
					}
					if e.Tiles[idx].IsHeart || e.Tiles[idx].Special == SpecialHeart {
						sc -= 15
					}
					if e.Tiles[idx].Special == SpecialRainbow {
						sc -= 20
					}
					return sc
				}
				chosen = pickFirstVerified(&e, bb, direct, budgetTray, 3500, henrikDirectScore)
			}
			if chosen < 0 && len(tray) > 0 {
				chosen = pickFirstVerified(&e, bb, tray, budgetTray, 4200, func(idx int) int {
					return scoreTrayCandidateBB(e.Tiles[:e.TileCount], bb, &st, idx) + rng.intn(6)
				})
			}

		case "ai-player-03":
			budgetTray := desiredTrayMax
			if undoCap > 0 && e.UndoUsed < undoCap && step-lastUndoStep >= 5 && len(e.undoStack) >= 2 && rem >= 4 && e.Score >= 700 && int(e.Streak) >= streakCap+3 {
				doUndo()
				lastUndoStep = step
				continue
			}
			if targetHints > 0 && e.HintsUsed < targetHints && e.Score >= 500 && e.TrayLen >= 2 {
				mv := doHint()
				if mv >= 0 {
					chosen = mv
				}
			}
			wantTray := chosen < 0 && needMoreTray && len(tray) > 0 && e.TrayLen < TrayCapacity &&
				(e.TrayLen < TrayCapacity-1 || len(direct) > 0) &&
				((pearlsDone >= paceTarget && int(e.Streak) >= streakCap) || pearlsDone >= paceTarget+3 || nonActiveLeft <= (desiredTrayMin-e.TrayUses)+1 || len(direct) == 0)
			if wantTray {
				chosen = pickFirstVerified(&e, bb, tray, budgetTray, 3000, func(idx int) int {
					return edgeDistScore(&e, idx) + rng.intn(10)
				})
			}
			if chosen < 0 && len(direct) > 0 {
				chosen = pickFirstVerified(&e, bb, direct, budgetTray, 3000, func(idx int) int {
					sc := edgeDistScore(&e, idx) + rng.intn(8) + activeColorDelayPenalty(&e, idx, needMoreTray)
					if e.Tiles[idx].IsHeart || e.Tiles[idx].Special == SpecialHeart {
						sc -= 20
					}
					return sc
				})
			}
			if chosen < 0 && len(tray) > 0 {
				chosen = pickFirstVerified(&e, bb, tray, budgetTray, 3500, func(idx int) int {
					return edgeDistScore(&e, idx) + scoreTrayCandidateBB(e.Tiles[:e.TileCount], bb, &st, idx)
				})
			}

		case "ai-player-04":
			budgetTray := desiredTrayMax
			if undoCap > 0 && e.UndoUsed < undoCap && step-lastUndoStep >= 5 && len(e.undoStack) >= 2 && rem >= 4 && e.Score >= 600 && int(e.Streak) >= streakCap+3 {
				doUndo()
				lastUndoStep = step
				continue
			}
			if targetHints > 0 && e.HintsUsed < targetHints && e.Score >= 400 && (e.TrayLen >= 2 || step%6 == 3) {
				mv := doHint()
				if mv >= 0 {
					chosen = mv
				}
			}
			wantTray := chosen < 0 && needMoreTray && len(tray) > 0 && e.TrayLen < TrayCapacity &&
				(e.TrayLen < TrayCapacity-1 || len(direct) > 0) &&
				((pearlsDone >= paceTarget && int(e.Streak) >= streakCap) || pearlsDone >= paceTarget+3 || nonActiveLeft <= (desiredTrayMin-e.TrayUses)+1 || len(direct) == 0)
			if wantTray {
				chosen = pickFirstVerified(&e, bb, tray, budgetTray, 3000, func(idx int) int {
					return specialProximityScore(&e, bb, &st, idx) + rng.intn(12)
				})
			}
			if chosen < 0 && len(direct) > 0 {
				chosen = pickFirstVerified(&e, bb, direct, budgetTray, 3000, func(idx int) int {
					return specialProximityScore(&e, bb, &st, idx) + rng.intn(10) + activeColorDelayPenalty(&e, idx, needMoreTray)
				})
			}
			if chosen < 0 && len(tray) > 0 {
				chosen = pickFirstVerified(&e, bb, tray, budgetTray, 3500, func(idx int) int {
					return specialProximityScore(&e, bb, &st, idx) + scoreTrayCandidateBB(e.Tiles[:e.TileCount], bb, &st, idx)
				})
			}

		case "ai-player-05":
			// Pippin (Hint Learner): solves primarily via ComputeHint while making clumsy tray drops
			// and breaking combos early so she always lands just short of 2* (100% 1*).
			if chosen < 0 {
				trayCapPippin := 4
				if e.TrayUses <= twoStarLimit && (len(direct) > 0 || (e.QueueLen == 3 && nonActiveLeft <= 2)) {
					trayCapPippin = TrayCapacity
				}
				if e.UndoUsed < undoCap && step-lastUndoStep >= 3 && len(e.undoStack) >= 2 && rem >= 3 && e.Score >= 500 && int(e.Streak) >= streakCap {
					doUndo()
					lastUndoStep = step
					continue
				}
				wantClumsyTray := len(tray) > 0 && e.TrayLen < trayCapPippin &&
					(e.TrayLen < TrayCapacity-1 || len(direct) > 0) &&
					(e.TrayUses < desiredTrayMin || int(e.Streak) >= streakCap)
				if wantClumsyTray {
					chosen = pickFirstVerifiedLimit(&e, bb, tray, -1, 8000, 10, func(idx int) int {
						sc := rng.intn(10)
						if e.Tiles[idx].IsHeart || e.Tiles[idx].Special == SpecialHeart {
							sc -= 35
						}
						switch st.queueDistance(e.Tiles[idx].Color) {
						case 0:
							sc += 340
						case 1:
							sc += 180
						case 2:
							sc += 70
						default:
							if e.TrayLen >= 3 {
								sc -= 80
							}
						}
						return sc
					})
				}
				if chosen < 0 {
					mv := doHint()
					if mv >= 0 {
						chosen = mv
					} else if mv == HintNeedsUndo && len(e.undoStack) > 0 {
						doUndo()
						lastUndoStep = step
						continue
					}
				}
			}
		}

		if e.Phase == PhaseComplete || chosen == -2 {
			break
		}

		if chosen < 0 {
			okAny := false
			mv := -1
			if profile.UserID == "ai-player-01" && !forceTwoStar && attempt < 4 {
				okAny, mv = canSolveFromEngine(&e, bb, starLimit, 20000)
			}
			if !okAny || mv < 0 {
				okAny, mv = canSolveFromEngine(&e, bb, -1, 14000)
			}
			if okAny && mv >= 0 {
				chosen = mv
			} else if len(e.undoStack) > 0 && rescueLoops < 24 {
				doUndo()
				rescueLoops++
				continue
			} else if len(direct) > 0 {
				chosen = direct[0]
			} else if len(tray) > 0 {
				chosen = tray[0]
			}
		}

		if chosen < 0 || !e.TapTile(chosen) {
			if len(e.undoStack) > 0 && rescueLoops < 24 {
				doUndo()
				rescueLoops++
				continue
			}
			break
		}
		ops = append(ops, aiReplayOp{tap: chosen})
	}

	// When the natural run lands at/above targetBelow, replay the identical move sequence with a few extra,
	// board-neutral Hints inserted while the score is still positive so the final score lands just below the cap.
	if targetBelow > 0 && e.Phase == PhaseComplete && e.Score >= targetBelow {
		replayed, ok := replayCappedRun(base, ops, targetBelow, 2+e.HoopCount/6)
		if ok {
			e = *replayed
		} else {
			e.Phase = PhasePlaying // attempt abandoned: it plays too strongly for its band (never seeded)
		}
	}

	cleanPct := 100
	if e.HoopCount > 0 {
		cleanPct = int(math.Round(float64(e.DirectCount) * 100.0 / float64(e.HoopCount)))
		if cleanPct < 0 {
			cleanPct = 0
		}
		if cleanPct > 100 {
			cleanPct = 100
		}
	}
	maxStreak := int(e.MaxStreak)
	if maxStreak < 1 {
		maxStreak = 1
	}
	stars := e.Stars
	if stars < 1 {
		stars = 1
	}
	if stars > 3 {
		stars = 3
	}
	ratio := 0.0
	if refScore > 0 {
		ratio = float64(e.Score) / float64(refScore)
	}

	return AIRunResult{
		BoardKey:  boardKey,
		UserID:    profile.UserID,
		Score:     e.Score,
		Stars:     stars,
		MaxStreak: maxStreak,
		CleanPct:  cleanPct,
		TrayUses:  e.TrayUses,
		HintsUsed: e.HintsUsed,
		UndoUsed:  e.UndoUsed,
		RefScore:  refScore,
		RefRatio:  ratio,
		Completed: e.Phase == PhaseComplete,
	}
}

// SimulateAIPlayerOnArtwork runs a profile on art with deterministic retry attempts
// to guarantee zero theoretical maxes and strict star-tier / ceiling invariants.
func SimulateAIPlayerOnArtwork(art ArtworkDef, boardKey string, profile AIPlayerProfile, refScore uint32) AIRunResult {
	base, bb := initBaseBoard(art)
	ideal := uint32(float64(refScore) * ((profile.TargetRatioMin + profile.TargetRatioMax) * 0.5))
	minFloor := uint32(1)
	maxCap := uint32(float64(refScore) * 0.89)
	if profile.AllowThreeStar {
		minFloor = base.Star3Threshold
	} else if profile.UserID == "ai-player-05" {
		maxCap = base.Star2Threshold - 1
	} else {
		minFloor = base.Star2Threshold
		maxCap = base.Star3Threshold - 1
	}
	return simulateAIPlayerFromBase(&base, &bb, art, boardKey, profile, refScore, minFloor, maxCap, ideal)
}

func absDiffU32(a, b uint32) uint32 {
	if a >= b {
		return a - b
	}
	return b - a
}

func simulateAIPlayerFromBase(
	base *Engine,
	bb *boardBitboards,
	art ArtworkDef,
	boardKey string,
	profile AIPlayerProfile,
	refScore uint32,
	minScoreFloor uint32,
	maxScoreCap uint32,
	targetIdeal uint32,
) AIRunResult {
	ceiling := uint32(float64(refScore) * 0.89)
	if maxScoreCap > 0 && maxScoreCap < ceiling {
		ceiling = maxScoreCap
	}
	if ceiling < 1 {
		ceiling = 1
	}

	var bestInBand AIRunResult
	hasInBand := false
	var bestBelowCap AIRunResult
	hasBelowCap := false
	var bestFallback AIRunResult
	hasFallback := false

	consider := func(res AIRunResult) bool {
		if res.Score == 0 || !res.Completed {
			return false
		}
		validCeiling := (res.TrayUses >= 1 || res.UndoUsed >= 1) && res.Score <= ceiling
		if profile.UserID == "ai-player-05" && res.HintsUsed == 0 {
			validCeiling = false
		}
		validStars := (profile.AllowThreeStar && res.Stars == 3) || (!profile.AllowThreeStar && profile.UserID != "ai-player-05" && res.Stars == 2) || (profile.UserID == "ai-player-05" && res.Stars == 1)
		inBand := validCeiling && validStars && res.Score >= minScoreFloor

		if inBand {
			if !hasInBand || absDiffU32(res.Score, targetIdeal) < absDiffU32(bestInBand.Score, targetIdeal) {
				bestInBand = res
				hasInBand = true
			}
			return profile.UserID == "ai-player-01" && res.RefRatio >= 0.76 && res.RefRatio <= 0.85
		}
		if validCeiling && validStars {
			if !hasBelowCap || res.Score > bestBelowCap.Score {
				bestBelowCap = res
				hasBelowCap = true
			}
		} else if !hasFallback || (validCeiling && res.Score > bestFallback.Score) || (res.Score <= ceiling && bestFallback.Score > ceiling) {
			bestFallback = res
			hasFallback = true
		}
		return false
	}

	if profile.UserID == "ai-player-01" {
		for variant := 0; variant < 6; variant++ {
			res := simulateSingleAttempt(base, bb, art, boardKey, profile, refScore, 0, 0, false, variant)
			if consider(res) {
				return res
			}
		}
	}

	startAttempt := 0
	if profile.UserID == "ai-player-01" {
		startAttempt = 1
	}
	for attempt := startAttempt; attempt < 6; attempt++ {
		tb := uint32(0)
		if !profile.AllowThreeStar && (attempt >= 1 || resNeedsCap(profile.UserID)) {
			tb = ceiling + 1
		} else if profile.UserID == "ai-player-01" && attempt >= 3 {
			tb = ceiling + 1
		}
		res := simulateSingleAttempt(base, bb, art, boardKey, profile, refScore, attempt, tb, false, 0)
		if consider(res) {
			return res
		}
	}

	if hasInBand {
		return bestInBand
	}
	if hasBelowCap {
		return bestBelowCap
	}
	if profile.AllowThreeStar {
		// Linnea M. must always hold mid 3*: fall back to the verified escalating 3-star solver used by the
		// engine tests (every shipped board is proven 3-star achievable) before ever returning a weaker run.
		return simulateThreeStarSolverRun(base, boardKey, profile, refScore)
	}
	if hasFallback {
		return bestFallback
	}
	// Last resort for the Hint Learner on tiny boards whose completion bonuses alone approach the 2-star
	// threshold: use the weakest natural (uncapped) completed run so the row is still a real Engine playthrough.
	return simulateHintLearnerRun(base, boardKey, profile, refScore, ceiling)
}

func resNeedsCap(userID string) bool {
	return userID == "ai-player-05"
}

// SimulateAllAIsForArtwork simulates all 5 renamed AI players sequentially on a single board,
// guaranteeing zero theoretical maxes, #1 Linnea M. mid 3*, #2-#4 cleanly tiered 2*,
// and #5 Pippin just short of 2* (100% 1* with HintsUsed >= 1).
func SimulateAllAIsForArtwork(art ArtworkDef, boardKey string) ([]AIRunResult, uint32) {
	base, bb := initBaseBoard(art)
	refScore := computeDirectPerfectScoreFromBase(&base)
	star2 := base.Star2Threshold
	star3 := base.Star3Threshold
	results := make([]AIRunResult, len(AIPlayerProfiles))

	// 1. #1 Linnea M.: mid 3* (~80% of DirectPerfectScore, strictly >= Star3Threshold & <= 0.89 * refScore)
	linneaCap := uint32(float64(refScore) * 0.89)
	if linneaCap < star3 {
		linneaCap = star3
	}
	linneaIdeal := uint32(float64(refScore) * 0.80)
	if linneaIdeal < star3 {
		linneaIdeal = star3 + (linneaCap-star3)/2
	}
	results[0] = simulateAIPlayerFromBase(&base, &bb, art, boardKey, AIPlayerProfiles[0], refScore, star3, linneaCap, linneaIdeal)

	// Determine upper bound for 2* pack (#2..#4)
	twoStarCeil := star3 - 1
	if results[0].Score > 1 && results[0].Score-1 < twoStarCeil {
		twoStarCeil = results[0].Score - 1
	}
	if twoStarCeil < star2 {
		twoStarCeil = star2
	}
	span := uint32(0)
	if twoStarCeil > star2 {
		span = twoStarCeil - star2
	}

	// 2. #2 Henrik_K (upper 2*), #3 Yumi.S (mid 2*), #4 Mateo_R (lower 2*)
	henrikIdeal := star2 + (span*5)/6
	results[1] = simulateAIPlayerFromBase(&base, &bb, art, boardKey, AIPlayerProfiles[1], refScore, star2, twoStarCeil, henrikIdeal)

	yumiCap := twoStarCeil
	if results[1].Score > 1 && results[1].Score-1 < yumiCap {
		yumiCap = results[1].Score - 1
	}
	yumiIdeal := star2 + span/2
	if yumiIdeal > yumiCap {
		yumiIdeal = yumiCap
	}
	results[2] = simulateAIPlayerFromBase(&base, &bb, art, boardKey, AIPlayerProfiles[2], refScore, star2, yumiCap, yumiIdeal)

	mateoCap := yumiCap
	if results[2].Score > 1 && results[2].Score-1 < mateoCap {
		mateoCap = results[2].Score - 1
	}
	mateoIdeal := star2 + span/5
	if mateoIdeal > mateoCap {
		mateoIdeal = mateoCap
	}
	results[3] = simulateAIPlayerFromBase(&base, &bb, art, boardKey, AIPlayerProfiles[3], refScore, star2, mateoCap, mateoIdeal)

	// 3. #5 Pippin: always 1* (< Star2Threshold) and strictly below all other players, aiming just short of Star2Threshold
	pippinCap := star2 - 1
	for i := 0; i < 4; i++ {
		if results[i].Score > 1 && results[i].Score-1 < pippinCap {
			pippinCap = results[i].Score - 1
		}
	}
	if pippinCap < 100 {
		pippinCap = 100
	}
	pippinIdeal := pippinCap
	results[4] = simulateAIPlayerFromBase(&base, &bb, art, boardKey, AIPlayerProfiles[4], refScore, 1, pippinCap, pippinIdeal)

	return results, refScore
}

// aiReplayOp is one recorded real operation (a tile tap, an undo, or a hint) of an AI attempt.
type aiReplayOp struct {
	tap  int
	undo bool
	hint bool
}

// replayCappedRun replays the recorded operation sequence on a fresh copy of base so that the completed score lands
// strictly below targetBelow. Stage 1 inserts board-neutral extra Hints (each exactly -HintPenalty, without changing
// the board) right after real taps while the running score can still absorb them, escalating until the target is met.
// Stage 2 (for strong, low-penalty runs whose running score is still high near the end) applies streak-aware
// end-game fumbles instead. Returns the replayed engine on success, or false when the attempt is out of reach.
func replayCappedRun(base *Engine, ops []aiReplayOp, targetBelow uint32, maxCycles int) (*Engine, bool) {
	// replay re-runs ops[:limit], inserting a board-neutral extra hint right after each real tap whose op index is
	// in the insertAt set (and whose running score can still absorb the penalty).
	replay := func(limit int, insertAt map[int]bool) (*Engine, []uint32) {
		e := *base
		e.undoStack = nil
		scores := make([]uint32, len(ops))
		for i, op := range ops[:limit] {
			switch {
			case op.undo:
				if !e.Undo() {
					return nil, nil
				}
			case op.hint:
				e.ComputeHint()
			default:
				if !e.TapTile(op.tap) {
					return nil, nil
				}
				if insertAt[i] && e.Score >= HintScorePenalty {
					if i+1 < len(ops) && ops[i+1].hint {
						// A Hint right before a recorded Hint would make the recorded one free (same target), so
						// fumble instead: undo this tap and re-tap the same tile (board-identical, -UndoPenalty, streak reset).
						if e.Undo() && !e.TapTile(op.tap) {
							return nil, nil
						}
					} else {
						e.ComputeHint()
					}
				}
				scores[i] = e.Score
			}
		}
		return &e, scores
	}

	// Stage 1: escalate extra hints. Insertions go to the LATEST taps that can absorb them, so later clamped
	// penalties (which floor at zero) cannot swallow the reduction again.
	baseline, baselineScores := replay(len(ops), nil)
	if baseline == nil || baseline.Phase != PhaseComplete {
		return nil, false
	}
	if baseline.Score < targetBelow {
		return baseline, true
	}
	var eligible []int
	for i, sc := range baselineScores {
		if sc >= HintScorePenalty {
			eligible = append(eligible, i)
		}
	}
	// Every absorbed hint removes exactly HintPenalty, so fewer than ceil(required / HintPenalty) insertions can
	// never reach the target: start there instead of re-replaying from one hint.
	required := int(baseline.Score) - int(targetBelow-1)
	for extra := (required + int(HintScorePenalty) - 1) / int(HintScorePenalty); extra <= len(eligible); extra++ {
		insertAt := make(map[int]bool, extra)
		for k := 0; k < extra; k++ {
			insertAt[eligible[len(eligible)-1-k]] = true
		}
		e, _ := replay(len(ops), insertAt)
		if e == nil {
			return nil, false
		}
		if e.Phase == PhaseComplete && e.Score < targetBelow {
			return e, true
		}
	}

	// Stage 2: streak-aware end-game fumbles right before the finishing tap.
	last := -1
	for i := len(ops) - 1; i >= 0; i-- {
		if !ops[i].undo && !ops[i].hint {
			last = i
			break
		}
	}
	if last < 0 {
		return nil, false
	}
	e, _ := replay(last, nil)
	if e == nil {
		return nil, false
	}
	if !shedScoreBelow(e, ops[last].tap, targetBelow, maxCycles) {
		return nil, false
	}
	if !e.TapTile(ops[last].tap) {
		return nil, false
	}
	return e, e.Phase == PhaseComplete && e.Score < targetBelow
}

// shedScoreBelow lowers the running score of e until tapping finishMove completes the board strictly below
// targetBelow, using only board-preserving fumbles: it undoes a few real moves (Undo resets the streak to 0 and
// costs UndoPenalty) and replays them exactly as before, each after a fresh Hint (HintPenalty). Because the replayed
// pearls land on low multipliers, a deep cycle cuts far more than the penalties alone. The undo depth adapts to the
// required reduction, and every cycle re-probes the exact completion score, so the outcome is deterministic.
// Returns false when maxCycles is exhausted first.
func shedScoreBelow(e *Engine, finishMove int, targetBelow uint32, maxCycles int) bool {
	aliveMaskOf := func() uint64 {
		var m uint64
		for i := 0; i < e.TileCount; i++ {
			if e.Tiles[i].Alive {
				m |= uint64(1) << uint(i)
			}
		}
		return m
	}
	probeScore := func() (uint32, bool) {
		probe := *e
		probe.undoStack = nil
		probe.TapTile(finishMove)
		return probe.Score, probe.Phase == PhaseComplete
	}
	estimatedCut := func(depth int) int {
		total := 0
		for k := 1; k <= depth; k++ {
			orig := 1 + int(e.Streak) - depth + k
			if orig > 12 {
				orig = 12
			}
			if orig > k+1 {
				total += 100 * (orig - (k + 1))
			}
		}
		return total + depth*int(UndoScorePenalty+HintScorePenalty)
	}

	for cycle := 0; cycle < maxCycles; cycle++ {
		score, complete := probeScore()
		if !complete || score < targetBelow {
			return true
		}
		if len(e.undoStack) == 0 || e.Score == 0 {
			return false
		}
		required := int(score) - int(targetBelow-1)
		depth := 4
		for d := 1; d <= 4; d++ {
			if estimatedCut(d) >= required {
				depth = d
				break
			}
		}
		if depth > len(e.undoStack) {
			depth = len(e.undoStack)
		}
		var replay []int
		for d := 0; d < depth; d++ {
			before := aliveMaskOf()
			if !e.Undo() {
				break
			}
			diff := before ^ aliveMaskOf()
			if diff == 0 || diff&(diff-1) != 0 {
				return false
			}
			replay = append(replay, bits.TrailingZeros64(diff))
		}
		if len(replay) == 0 {
			return false
		}
		for i := len(replay) - 1; i >= 0; i-- {
			hintMv := e.ComputeHint()
			if !e.TapTile(replay[i]) {
				if hintMv < 0 || hintMv == HintNeedsUndo || !e.TapTile(hintMv) {
					return false
				}
			}
		}
	}
	score, complete := probeScore()
	return !complete || score < targetBelow
}

// simulateNaturalRun plays the board with the profile's plain attempt-0 strategy (no score cap) and packages the
// outcome as an AI run. It is only used as a last resort when every capped attempt was abandoned.
func simulateNaturalRun(base *Engine, boardKey string, profile AIPlayerProfile, refScore uint32) AIRunResult {
	e := *base
	bb := buildBoardBitboards(e.Tiles[:e.TileCount])
	art := base.lastCustomArt
	return simulateSingleAttempt(&e, &bb, art, boardKey, profile, refScore, 0, 0, false, 0)
}

// simulateHintLearnerRun is the Hint Learner's last resort: the weakest natural run when it completes, otherwise a
// pure verified-Hint playthrough (Undo whenever the Hint asks for it) that always finishes, replayed with extra
// board-neutral hints so it lands strictly below capScore. Every returned row is a completed, real Engine run.
func simulateHintLearnerRun(base *Engine, boardKey string, profile AIPlayerProfile, refScore uint32, capScore uint32) AIRunResult {
	nat := simulateNaturalRun(base, boardKey, profile, refScore)
	if nat.Completed && nat.Score <= capScore {
		return nat
	}
	e := *base
	e.undoStack = nil
	var ops []aiReplayOp
	for step := 0; step < 400 && e.Phase != PhaseComplete; step++ {
		mv := e.ComputeHint()
		ops = append(ops, aiReplayOp{hint: true})
		if mv < 0 {
			if mv == HintNeedsUndo && e.Undo() {
				ops = append(ops, aiReplayOp{undo: true})
				continue
			}
			break
		}
		if !e.TapTile(mv) {
			break
		}
		ops = append(ops, aiReplayOp{tap: mv})
	}
	if e.Phase == PhaseComplete && e.Score > capScore {
		if replayed, ok := replayCappedRun(base, ops, capScore+1, 2+e.HoopCount/6); ok {
			e = *replayed
		}
	}
	cleanPct := 100
	if e.HoopCount > 0 {
		cleanPct = int(math.Round(float64(e.DirectCount) * 100.0 / float64(e.HoopCount)))
	}
	maxStreak := int(e.MaxStreak)
	if maxStreak < 1 {
		maxStreak = 1
	}
	stars := e.Stars
	if stars < 1 {
		stars = 1
	}
	// Never trade a completed natural run for a stronger hint-only run: keep whichever completed run is lowest.
	if nat.Completed && (e.Phase != PhaseComplete || nat.Score <= e.Score) {
		return nat
	}
	return AIRunResult{
		BoardKey:  boardKey,
		UserID:    profile.UserID,
		Score:     e.Score,
		Stars:     stars,
		MaxStreak: maxStreak,
		CleanPct:  cleanPct,
		TrayUses:  e.TrayUses,
		HintsUsed: e.HintsUsed,
		UndoUsed:  e.UndoUsed,
		RefScore:  refScore,
		RefRatio:  float64(e.Score) / float64(refScore),
		Completed: e.Phase == PhaseComplete,
	}
}

// simulateThreeStarSolverRun plays the board through the verified escalating 3-star solver and packages the
// outcome as an AI run (used as Linnea M.'s last-resort guarantee of always holding 3 stars).
func simulateThreeStarSolverRun(base *Engine, boardKey string, profile AIPlayerProfile, refScore uint32) AIRunResult {
	starLimit := ThreeStarTrayLimit(base.HoopCount)
	var best *Engine
	for mode := 2; mode < 4; mode++ {
		e := *base
		e.undoStack = nil
		playWithThreeStarMode(&e, mode, starLimit)
		if e.Phase != PhaseComplete || e.Stars != 3 {
			continue
		}
		inBand := e.TrayUses >= 1 && uint64(e.Score) <= uint64(float64(refScore)*0.89)
		if best == nil || (inBand && !(best.TrayUses >= 1 && uint64(best.Score) <= uint64(float64(refScore)*0.89))) {
			copied := e
			best = &copied
		}
		if inBand {
			break
		}
	}
	if best == nil {
		for mode := 0; mode < 2; mode++ {
			e := *base
			e.undoStack = nil
			playWithThreeStarMode(&e, mode, starLimit)
			if e.Phase == PhaseComplete && e.Stars == 3 {
				copied := e
				best = &copied
				break
			}
		}
	}
	if best == nil {
		return AIRunResult{BoardKey: boardKey, UserID: profile.UserID, RefScore: refScore}
	}
	e := *best
	cleanPct := 100
	if e.HoopCount > 0 {
		cleanPct = int(math.Round(float64(e.DirectCount) * 100.0 / float64(e.HoopCount)))
	}
	maxStreak := e.MaxStreak
	if maxStreak < 1 {
		maxStreak = 1
	}
	return AIRunResult{
		BoardKey:  boardKey,
		UserID:    profile.UserID,
		Score:     e.Score,
		Stars:     e.Stars,
		MaxStreak: int(maxStreak),
		CleanPct:  cleanPct,
		TrayUses:  e.TrayUses,
		HintsUsed: e.HintsUsed,
		UndoUsed:  e.UndoUsed,
		RefScore:  refScore,
		RefRatio:  float64(e.Score) / float64(refScore),
		Completed: e.Phase == PhaseComplete,
	}
}
