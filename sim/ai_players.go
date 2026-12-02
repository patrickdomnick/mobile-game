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
}

// AIPlayerProfiles lists the 10 AI leaderboard competitors in rank-archetype order
// from average-to-decent 3-star ceiling (#1-#2) through 2-star majority (#3-#8) down to
// 1-star rock-bottom Hint Crutch (#10). Target ratios are relative to DirectPerfectScore.
var AIPlayerProfiles = []AIPlayerProfile{
	{
		UserID:         "ai-player-01",
		DisplayName:    "Clara V.",
		AvatarColor:    "#e8245a",
		Personality:    "Methodical Weaver",
		Strategy:       "Natural 1-ply direct-first 3-star play with clustered early/unavoidable tray detours",
		AllowThreeStar: true,
		TargetRatioMin: 0.72,
		TargetRatioMax: 0.87,
	},
	{
		UserID:         "ai-player-02",
		DisplayName:    "Oskar L.",
		AvatarColor:    "#1fd1eb",
		Personality:    "Steady Artisan",
		Strategy:       "Single-color tunnel vision (Active[0] before Active[1]), lower 3-star on diff<=5 and top 2-star on harder boards",
		AllowThreeStar: true,
		TargetRatioMin: 0.56,
		TargetRatioMax: 0.80,
	},
	{
		UserID:         "ai-player-03",
		DisplayName:    "Maren",
		AvatarColor:    "#ffd026",
		Personality:    "Edge Sweeper",
		Strategy:       "Peels outermost grid perimeter first, pacing tray drops evenly into upper 2-star range",
		AllowThreeStar: false,
		TargetRatioMin: 0.48,
		TargetRatioMax: 0.67,
	},
	{
		UserID:         "ai-player-04",
		DisplayName:    "Kenji_P",
		AvatarColor:    "#2ad474",
		Personality:    "Heart Hunter",
		Strategy:       "Prioritizes freeing Hearts, Rainbows, and Locked vaults with paced 2-star tray digs",
		AllowThreeStar: false,
		TargetRatioMin: 0.46,
		TargetRatioMax: 0.66,
	},
	{
		UserID:         "ai-player-05",
		DisplayName:    "Sora.K",
		AvatarColor:    "#0aebff",
		Personality:    "Cascade Chaser",
		Strategy:       "Stages next-queued colors in tray across all phases to chase cascades in 2-star range",
		AllowThreeStar: false,
		TargetRatioMin: 0.44,
		TargetRatioMax: 0.64,
	},
	{
		UserID:         "ai-player-06",
		DisplayName:    "Tessa B.",
		AvatarColor:    "#a855f7",
		Personality:    "Second-Thought",
		Strategy:       "Impulsive central taps with frequent mid-board Undo backtracking in mid 2-star range",
		AllowThreeStar: false,
		TargetRatioMin: 0.40,
		TargetRatioMax: 0.60,
	},
	{
		UserID:         "ai-player-07",
		DisplayName:    "Dario F.",
		AvatarColor:    "#ff7b29",
		Personality:    "Top-Down Scanner",
		Strategy:       "Strict row-major reading-order scan with paced tray drops and occasional rescue Hint",
		AllowThreeStar: false,
		TargetRatioMin: 0.38,
		TargetRatioMax: 0.58,
	},
	{
		UserID:         "ai-player-08",
		DisplayName:    "Nadia R.",
		AvatarColor:    "#ff1a94",
		Personality:    "Cautious Nudge",
		Strategy:       "Plays safe outer stitches and relies on periodic Hints in lower 2-star range",
		AllowThreeStar: false,
		TargetRatioMin: 0.34,
		TargetRatioMax: 0.54,
	},
	{
		UserID:         "ai-player-09",
		DisplayName:    "Bramwell",
		AvatarColor:    "#39ff7e",
		Personality:    "Chaotic Dabbler",
		Strategy:       "Heavy tray churn past 2-star limit with tiny streaks, panic Undos, and rescue Hints",
		AllowThreeStar: false,
		TargetRatioMin: 0.24,
		TargetRatioMax: 0.46,
	},
	{
		UserID:         "ai-player-10",
		DisplayName:    "MiloStitch",
		AvatarColor:    "#f5c233",
		Personality:    "Hint Crutch",
		Strategy:       "Solves exclusively via ComputeHint while dropping safe near-queued pearls past 1-star threshold (rock bottom)",
		AllowThreeStar: false,
		TargetRatioMin: 0.04,
		TargetRatioMax: 0.36,
	},
}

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
	pearls := base.HoopCount
	if pearls <= 0 {
		return 10_000
	}
	multSum := 0
	for i := 1; i <= pearls; i++ {
		m := 1 + i
		if m > 12 {
			m = 12
		}
		multSum += m
	}
	colors := 0
	for c := 0; c < NumColors; c++ {
		if base.Remain[c] > 0 {
			colors++
		}
	}
	layers := 0
	for l := 0; l < MaxLayers; l++ {
		if base.LayerTotal[l] > 0 {
			layers++
		}
	}
	hearts := 0
	rainbows := 0
	for i := 0; i < base.TileCount; i++ {
		t := base.Tiles[i]
		if !t.Alive {
			continue
		}
		if t.IsHeart || t.Special == SpecialHeart {
			hearts++
		}
		if t.Special == SpecialRainbow {
			rainbows++
		}
	}
	return uint32(100*multSum + colors*500 + layers*750 + 2250 + hearts*450 + rainbows*250)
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
	twoStarLimit := e.HoopCount / 3

	// Per-personality target tray budget
	desiredTrayMin := 1
	desiredTrayMax := starLimit
	switch profile.UserID {
	case "ai-player-01": // Clara V. — natural average-to-decent 3* (never 0-tray max; 2* fallback only on extreme impossible-3* ceiling cases)
		desiredTrayMin = 1
		if attempt == 1 {
			desiredTrayMin = maxInt(1, starLimit/2)
		} else if attempt >= 2 && attempt <= 3 {
			desiredTrayMin = maxInt(1, starLimit)
		} else if attempt >= 4 {
			desiredTrayMin = minInt(twoStarLimit, starLimit+1)
		}
		desiredTrayMax = maxInt(desiredTrayMin, starLimit)
		if attempt >= 4 {
			desiredTrayMax = twoStarLimit
		}
	case "ai-player-02": // Oskar L. — lower 3* on diff<=5, upper 2* on diff>=6 (or retry fallback)
		if !forceTwoStar && art.Difficulty <= 5 && attempt < 3 {
			desiredTrayMin = maxInt(1, (starLimit*2)/3)
			desiredTrayMax = maxInt(desiredTrayMin, starLimit)
			if attempt >= 1 {
				desiredTrayMin = maxInt(1, starLimit)
			}
		} else {
			desiredTrayMin = minInt(twoStarLimit, starLimit+1+maxInt(0, (twoStarLimit-starLimit)/3))
			desiredTrayMax = maxInt(desiredTrayMin, twoStarLimit)
		}
	case "ai-player-03": // Maren — upper 2*
		desiredTrayMin = minInt(twoStarLimit, starLimit+1+maxInt(0, (twoStarLimit-starLimit)/3))
		desiredTrayMax = maxInt(desiredTrayMin, twoStarLimit)
	case "ai-player-04": // Kenji_P — upper-mid 2*
		desiredTrayMin = minInt(twoStarLimit, starLimit+1+maxInt(0, (twoStarLimit-starLimit)/2))
		desiredTrayMax = maxInt(desiredTrayMin, twoStarLimit)
	case "ai-player-05": // Sora.K — mid 2*
		desiredTrayMin = minInt(twoStarLimit, starLimit+1+maxInt(0, (twoStarLimit-starLimit)*3/5))
		desiredTrayMax = maxInt(desiredTrayMin, twoStarLimit)
	case "ai-player-06": // Tessa B. — mid 2* with Undos
		desiredTrayMin = minInt(twoStarLimit, starLimit+1+maxInt(0, (twoStarLimit-starLimit)*2/3))
		desiredTrayMax = maxInt(desiredTrayMin, twoStarLimit)
	case "ai-player-07": // Dario F. — lower-mid 2*
		desiredTrayMin = minInt(twoStarLimit, starLimit+1+maxInt(0, (twoStarLimit-starLimit)*3/4))
		desiredTrayMax = maxInt(desiredTrayMin, twoStarLimit)
	case "ai-player-08": // Nadia R. — lower 2* (may hit 1* on diff>=13)
		if art.Difficulty >= 13 {
			desiredTrayMin = twoStarLimit + 1
			desiredTrayMax = e.HoopCount
		} else {
			desiredTrayMin = twoStarLimit
			desiredTrayMax = maxInt(desiredTrayMin, twoStarLimit)
		}
	case "ai-player-09": // Bramwell — 1* target (or capped 2* if edge fallback requested)
		if forceTwoStar {
			desiredTrayMin = twoStarLimit
			desiredTrayMax = twoStarLimit
		} else {
			desiredTrayMin = twoStarLimit + 1
			desiredTrayMax = e.HoopCount
		}
	case "ai-player-10": // MiloStitch — Rock-bottom 1* Hint Crutch
		desiredTrayMin = twoStarLimit + 2
		desiredTrayMax = e.HoopCount
	}

	undoCap := 0
	targetHints := 0
	switch profile.UserID {
	case "ai-player-01":
		if attempt >= 4 {
			undoCap = 8 + attempt*2
		}
	case "ai-player-02":
		if forceTwoStar || art.Difficulty >= 6 || attempt >= 3 {
			undoCap = 2 + attempt*2
		}
	case "ai-player-03":
		undoCap = attempt * 3
	case "ai-player-04":
		undoCap = attempt * 3
	case "ai-player-05":
		undoCap = attempt * 3
	case "ai-player-06":
		undoCap = 3 + rng.intn(2) + attempt*3
	case "ai-player-07":
		undoCap = 1 + attempt*3
		targetHints = 1
	case "ai-player-08":
		undoCap = 2 + attempt*3
		targetHints = 2 + minInt(4, e.HoopCount/14)
	case "ai-player-09":
		undoCap = 3 + e.HoopCount/12 + attempt*4
		targetHints = 2 + e.HoopCount/12 + attempt*2
	case "ai-player-10":
		undoCap = 6 + attempt*3
		targetHints = e.HoopCount + 25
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
			streakCap = 8
		default:
			streakCap = 5
		}
	case "ai-player-02":
		if !forceTwoStar && art.Difficulty <= 5 && attempt < 3 {
			streakCap = maxInt(6, 12-attempt*2)
		} else {
			streakCap = maxInt(4, 7-attempt)
		}
	case "ai-player-03":
		streakCap = maxInt(4, 7-attempt)
	case "ai-player-04":
		streakCap = maxInt(4, 6-attempt)
	case "ai-player-05":
		streakCap = maxInt(4, 6-attempt)
	case "ai-player-06":
		streakCap = maxInt(3, 5-attempt)
	case "ai-player-07":
		streakCap = maxInt(3, 5-attempt)
	case "ai-player-08":
		streakCap = maxInt(3, 4-attempt)
	case "ai-player-09":
		streakCap = 2
	case "ai-player-10":
		streakCap = 1
	}

	// For non-3* profiles on small 3-color boards, we cannot exceed total non-active tiles.
	if (!profile.AllowThreeStar || forceTwoStar || (profile.UserID == "ai-player-02" && art.Difficulty >= 6)) && e.QueueLen == 3 {
		maxPossible := countNonActiveBoardTiles(&e)
		if desiredTrayMin > maxPossible {
			desiredTrayMin = maxPossible
		}
	}

	rescueLoops := 0
	lastUndoStep := -10
	for step := 0; step < 360 && e.Phase != PhaseComplete; step++ {
		if e.Phase == PhaseTrayFull {
			if len(e.undoStack) > 0 && rescueLoops < 24 {
				e.Undo()
				rescueLoops++
				continue
			}
			break
		}

		st := engineSolverState(&e)
		direct, tray := collectPlayableMoves(&e, bb, &st)

		if len(direct) == 0 && len(tray) == 0 {
			if len(e.undoStack) > 0 && rescueLoops < 24 {
				e.Undo()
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

		// Break overly long streaks on retry attempts via legal mid-board Undo
		if !profile.AllowThreeStar && undoCap > 0 && e.UndoUsed < undoCap && step-lastUndoStep >= 4 && len(e.undoStack) >= 2 && rem >= 3 && e.Score >= 700 && attempt >= 1 && int(e.Streak) >= streakCap+4 {
			e.Undo()
			lastUndoStep = step
			continue
		}

		// Ensure non-3* profiles never accidentally finish 3* on uneven 3-color boards
		if !profile.AllowThreeStar && rem <= 3 && e.TrayUses <= starLimit && e.UndoUsed == 0 && e.HintsUsed == 0 && len(e.undoStack) >= 1 {
			e.Undo()
			lastUndoStep = step
			continue
		}

		switch profile.UserID {
		case "ai-player-01":
			// Clara V.: Attempt 0 tests up to 6 strictly starLimit-enforced 3* strategy variants
			// (different active-color priorities, Heart affinity & tray ordering) so she finds a
			// high-streak 3* path naturally below 0.88 * DirectPerfectScore on hard 8x8 boards.
			if attempt >= 4 && undoCap > 0 && e.UndoUsed < undoCap && step-lastUndoStep >= 5 && len(e.undoStack) >= 2 && rem >= 4 && e.Score >= 800 && int(e.Streak) >= 6 {
				e.Undo()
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
			if forceTwoStar || art.Difficulty >= 6 || attempt >= 3 {
				budgetTray = twoStarLimit
			}
			if undoCap > 0 && e.UndoUsed < undoCap && step-lastUndoStep >= 5 && len(e.undoStack) >= 2 && rem >= 4 && e.Score >= 800 && int(e.Streak) >= streakCap+4 {
				e.Undo()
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
				oskarDirectScore := func(idx int) int {
					sc := rng.intn(6) + activeColorDelayPenalty(&e, idx, needMoreTray)
					if e.Active[0] >= 0 && int(e.Tiles[idx].Color) == e.Active[0] && e.Tiles[idx].Special != SpecialRainbow {
						sc += 40
					}
					if e.Tiles[idx].IsHeart || e.Tiles[idx].Special == SpecialHeart {
						sc -= 20
					}
					if e.Tiles[idx].Special == SpecialRainbow {
						sc -= 20
					}
					return sc
				}
				if !forceTwoStar && art.Difficulty <= 5 && attempt < 3 && !needMoreTray {
					chosen = pickMinExtraTray(&e, bb, direct, e.TrayUses, budgetTray, oskarDirectScore)
				} else {
					chosen = pickFirstVerified(&e, bb, direct, budgetTray, 3500, oskarDirectScore)
				}
			}
			if chosen < 0 && len(tray) > 0 {
				if !forceTwoStar && art.Difficulty <= 5 && attempt < 3 && !needMoreTray {
					chosen = pickMinExtraTray(&e, bb, tray, e.TrayUses+1, budgetTray, func(idx int) int {
						return scoreTrayCandidateBB(e.Tiles[:e.TileCount], bb, &st, idx) + rng.intn(6)
					})
				} else {
					chosen = pickFirstVerified(&e, bb, tray, budgetTray, 4200, func(idx int) int {
						return scoreTrayCandidateBB(e.Tiles[:e.TileCount], bb, &st, idx) + rng.intn(6)
					})
				}
			}

		case "ai-player-03":
			budgetTray := twoStarLimit
			wantTray := needMoreTray && len(tray) > 0 && e.TrayLen < TrayCapacity &&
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
			budgetTray := twoStarLimit
			wantTray := needMoreTray && len(tray) > 0 && e.TrayLen < TrayCapacity &&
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
			budgetTray := twoStarLimit
			nq := st.nextQueuedColor()
			wantTray := needMoreTray && len(tray) > 0 && e.TrayLen < TrayCapacity &&
				(e.TrayLen < TrayCapacity-1 || len(direct) > 0) &&
				((pearlsDone >= paceTarget && int(e.Streak) >= streakCap) || pearlsDone >= paceTarget+3 || nonActiveLeft <= (desiredTrayMin-e.TrayUses)+1 || len(direct) == 0)
			if wantTray {
				chosen = pickFirstVerified(&e, bb, tray, budgetTray, 3000, func(idx int) int {
					sc := rng.intn(10) + scoreTrayCandidateBB(e.Tiles[:e.TileCount], bb, &st, idx)
					if int(e.Tiles[idx].Color) == nq {
						sc += 60
					}
					return sc
				})
			}
			if chosen < 0 && len(direct) > 0 {
				chosen = pickFirstVerified(&e, bb, direct, budgetTray, 3000, func(idx int) int {
					sc := rng.intn(12) + activeColorDelayPenalty(&e, idx, needMoreTray)
					if e.Tiles[idx].IsHeart || e.Tiles[idx].Special == SpecialHeart {
						sc -= 30
					}
					return sc
				})
			}
			if chosen < 0 && len(tray) > 0 {
				chosen = pickFirstVerified(&e, bb, tray, budgetTray, 3500, func(idx int) int {
					return scoreTrayCandidateBB(e.Tiles[:e.TileCount], bb, &st, idx) + rng.intn(8)
				})
			}

		case "ai-player-06":
			budgetTray := twoStarLimit
			if e.UndoUsed < undoCap && len(e.undoStack) >= 2 && rem >= 3 && e.Score >= 600 && (step%6 == 4 || e.TrayLen >= 4) {
				e.Undo()
				lastUndoStep = step
				continue
			}
			wantTray := needMoreTray && len(tray) > 0 && e.TrayLen < TrayCapacity &&
				(e.TrayLen < TrayCapacity-1 || len(direct) > 0) &&
				((pearlsDone >= paceTarget && int(e.Streak) >= streakCap) || pearlsDone >= paceTarget+3 || nonActiveLeft <= (desiredTrayMin-e.TrayUses)+1 || len(direct) == 0)
			if wantTray {
				chosen = pickFirstVerified(&e, bb, tray, budgetTray, 3000, func(idx int) int {
					return -edgeDistScore(&e, idx) + rng.intn(14)
				})
			}
			if chosen < 0 && len(direct) > 0 {
				chosen = pickFirstVerified(&e, bb, direct, budgetTray, 3000, func(idx int) int {
					sc := -edgeDistScore(&e, idx) + rng.intn(14) + activeColorDelayPenalty(&e, idx, needMoreTray)
					if e.Tiles[idx].IsHeart || e.Tiles[idx].Special == SpecialHeart {
						sc -= 40
					}
					return sc
				})
			}
			if chosen < 0 && len(tray) > 0 {
				chosen = pickFirstVerified(&e, bb, tray, budgetTray, 3500, func(idx int) int {
					return scoreTrayCandidateBB(e.Tiles[:e.TileCount], bb, &st, idx) + rng.intn(12)
				})
			}

		case "ai-player-07":
			budgetTray := twoStarLimit
			if e.HintsUsed < targetHints && e.Score >= 400 && e.TrayLen >= 2 {
				mv := e.ComputeHint()
				if mv >= 0 {
					chosen = mv
				}
			}
			wantTray := chosen < 0 && needMoreTray && len(tray) > 0 && e.TrayLen < TrayCapacity &&
				(e.TrayLen < TrayCapacity-1 || len(direct) > 0) &&
				((pearlsDone >= paceTarget && int(e.Streak) >= streakCap) || pearlsDone >= paceTarget+3 || nonActiveLeft <= (desiredTrayMin-e.TrayUses)+1 || len(direct) == 0)
			if wantTray {
				chosen = pickFirstVerified(&e, bb, tray, budgetTray, 3000, func(idx int) int {
					t := e.Tiles[idx]
					return -(t.Row*e.GridCols+t.Col)*10 + rng.intn(4)
				})
			}
			if chosen < 0 && len(direct) > 0 {
				chosen = pickFirstVerified(&e, bb, direct, budgetTray, 3000, func(idx int) int {
					t := e.Tiles[idx]
					sc := -(t.Row*e.GridCols+t.Col)*10 + activeColorDelayPenalty(&e, idx, needMoreTray)
					if t.IsHeart || t.Special == SpecialHeart {
						sc -= 40
					}
					return sc
				})
			}
			if chosen < 0 && len(tray) > 0 {
				chosen = pickFirstVerified(&e, bb, tray, budgetTray, 3500, func(idx int) int {
					t := e.Tiles[idx]
					return -(t.Row*e.GridCols+t.Col)*10 + scoreTrayCandidateBB(e.Tiles[:e.TileCount], bb, &st, idx)
				})
			}

		case "ai-player-08":
			budgetTray := desiredTrayMax
			wantTray := needMoreTray && len(tray) > 0 && e.TrayLen < TrayCapacity &&
				(e.TrayLen < TrayCapacity-1 || len(direct) > 0) &&
				((pearlsDone >= paceTarget && int(e.Streak) >= streakCap) || pearlsDone >= paceTarget+3 || nonActiveLeft <= (desiredTrayMin-e.TrayUses)+1 || len(direct) == 0)
			if wantTray {
				chosen = pickFirstVerified(&e, bb, tray, budgetTray, 3000, func(idx int) int {
					return rng.intn(100)
				})
			}
			if chosen < 0 && e.HintsUsed < targetHints && e.Score >= 350 && (e.TrayLen >= 2 || step%5 == 2) {
				mv := e.ComputeHint()
				if mv >= 0 {
					chosen = mv
				} else if mv == HintNeedsUndo && len(e.undoStack) > 0 {
					e.Undo()
					lastUndoStep = step
					continue
				}
			}
			if chosen < 0 && len(direct) > 0 {
				chosen = pickFirstVerified(&e, bb, direct, budgetTray, 3000, func(idx int) int {
					sc := edgeDistScore(&e, idx) + rng.intn(10) + activeColorDelayPenalty(&e, idx, needMoreTray)
					if e.Tiles[idx].IsHeart || e.Tiles[idx].Special == SpecialHeart {
						sc -= 40
					}
					return sc
				})
			}
			if chosen < 0 && len(tray) > 0 {
				chosen = pickFirstVerified(&e, bb, tray, budgetTray, 3500, func(idx int) int {
					return scoreTrayCandidateBB(e.Tiles[:e.TileCount], bb, &st, idx) + rng.intn(6)
				})
			}

		case "ai-player-09":
			budgetTray := -1
			if forceTwoStar {
				budgetTray = twoStarLimit
			}
			streakLimit := 4
			if attempt > 0 {
				streakLimit = 2
			}
			if e.UndoUsed < undoCap && step-lastUndoStep >= 3 && len(e.undoStack) >= 2 && rem >= 3 && e.Score >= 500 &&
				(e.TrayLen >= 4 || int(e.Streak) >= streakLimit) {
				e.Undo()
				lastUndoStep = step
				continue
			}
			wantChurn := len(tray) > 0 && e.TrayLen < TrayCapacity &&
				(e.TrayLen < TrayCapacity-1 || len(direct) > 0) &&
				((!forceTwoStar && e.TrayUses <= twoStarLimit+2) || (forceTwoStar && needMoreTray && pearlsDone >= paceTarget) || int(e.Streak) >= streakCap || nonActiveLeft <= maxInt(0, desiredTrayMin-e.TrayUses)+1)
			if wantChurn {
				cands := tray
				if !forceTwoStar && e.TrayLen >= 2 && len(direct) > 0 {
					var near []int
					for _, idx := range tray {
						qd := st.queueDistance(e.Tiles[idx].Color)
						if qd == 0 || qd == 1 {
							near = append(near, idx)
						}
					}
					if len(near) > 0 {
						cands = near
					}
				}
				chosen = pickFirstVerifiedLimit(&e, bb, cands, budgetTray, 3000, 10, func(idx int) int {
					qd := st.queueDistance(e.Tiles[idx].Color)
					sc := rng.intn(10)
					if !forceTwoStar {
						switch qd {
						case 0:
							sc += 280
						case 1:
							sc += 120
						case 2:
							sc += 30
						default:
							if qd > 2 {
								sc += (10 - qd) * 5
							}
						}
					} else {
						if qd < 0 {
							qd = 9
						}
						sc += (10 - qd) * 20
					}
					return sc
				})
			}
			if chosen < 0 && e.HintsUsed < targetHints && e.Score >= 350 && step%4 == 1 {
				mv := e.ComputeHint()
				if mv >= 0 {
					chosen = mv
				}
			}
			if chosen < 0 && len(direct) > 0 {
				chosen = pickFirstVerified(&e, bb, direct, budgetTray, 3000, func(idx int) int {
					sc := rng.intn(20) + activeColorDelayPenalty(&e, idx, e.TrayUses <= desiredTrayMin)
					if e.Tiles[idx].IsHeart || e.Tiles[idx].Special == SpecialHeart {
						sc -= 50
					}
					return sc
				})
			}
			if chosen < 0 && len(tray) > 0 {
				chosen = pickFirstVerifiedLimit(&e, bb, tray, budgetTray, 3500, 10, func(idx int) int {
					qd := st.queueDistance(e.Tiles[idx].Color)
					if qd < 0 {
						qd = 9
					}
					return (10-qd)*20 + rng.intn(10)
				})
			}

		case "ai-player-10":
			// MiloStitch (Hint Crutch — Rock Bottom):
			// Solves every stitch via ComputeHint() while aggressively dropping qd==1/2 non-active pearls
			// so the tray fills & flushes past twoStarLimit (1*), keeping streaks broken at 0..1!
			trayCapMilo := 4
			if e.TrayUses <= twoStarLimit && (len(direct) > 0 || (e.QueueLen == 3 && nonActiveLeft <= 2)) {
				trayCapMilo = TrayCapacity
			}
			if attempt > 0 && e.UndoUsed < attempt*2 && step-lastUndoStep >= 3 && len(e.undoStack) >= 2 && rem >= 3 && e.Score >= 550 {
				e.Undo()
				lastUndoStep = step
				continue
			}
			wantClumsyTray := len(tray) > 0 && e.TrayLen < trayCapMilo &&
				(e.TrayLen < TrayCapacity-1 || len(direct) > 0) &&
				(e.TrayUses <= twoStarLimit+2 || int(e.Streak) >= streakCap || nonActiveLeft <= maxInt(0, twoStarLimit+1-e.TrayUses)+1)
			if wantClumsyTray {
				chosen = pickFirstVerifiedLimit(&e, bb, tray, -1, 8000, 10, func(idx int) int {
					sc := rng.intn(10)
					if e.Tiles[idx].IsHeart || e.Tiles[idx].Special == SpecialHeart {
						sc -= 30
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
				mv := e.ComputeHint()
				if targetBelow > 0 && mv >= 0 {
					probe0 := e
					probe0.undoStack = nil
					probe0.TapTile(mv)
					if probe0.Phase == PhaseComplete && probe0.Score >= targetBelow {
						for fumble := 0; fumble < 140 && len(e.undoStack) >= 1 && e.Score > 400; fumble++ {
							if !e.Undo() {
								break
							}
							mvUndo := e.ComputeHint()
							if mvUndo < 0 || !e.TapTile(mvUndo) {
								break
							}
							if e.Phase == PhaseComplete {
								if e.Score < targetBelow {
									chosen = -2
									break
								}
								continue
							}
							mvNext := e.ComputeHint()
							if mvNext < 0 {
								break
							}
							mv = mvNext
							probe2 := e
							probe2.undoStack = nil
							probe2.TapTile(mv)
							if probe2.Phase == PhaseComplete && probe2.Score < targetBelow {
								break
							}
							for stepFwd := 0; stepFwd < 6 && probe2.Phase != PhaseComplete && mv >= 0; stepFwd++ {
								if !e.TapTile(mv) {
									break
								}
								if e.Phase == PhaseComplete {
									chosen = -2
									break
								}
								mv = e.ComputeHint()
								if mv < 0 {
									break
								}
								probe2 = e
								probe2.undoStack = nil
								probe2.TapTile(mv)
							}
							if chosen == -2 || (probe2.Phase == PhaseComplete && probe2.Score < targetBelow) {
								break
							}
						}
					}
				}
				if chosen != -2 {
					if mv >= 0 {
						chosen = mv
					} else if mv == HintNeedsUndo && len(e.undoStack) > 0 {
						e.Undo()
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
				e.Undo()
				rescueLoops++
				continue
			} else if len(direct) > 0 {
				chosen = direct[0]
			} else if len(tray) > 0 {
				chosen = tray[0]
			}
		}

		// For AIs 1..9 when targetBelow > 0 (retry cap safety), ensure the final tap lands below targetBelow
		if profile.UserID != "ai-player-10" && targetBelow > 0 && chosen >= 0 {
			probe0 := e
			probe0.undoStack = nil
			probe0.TapTile(chosen)
			if probe0.Phase == PhaseComplete && probe0.Score >= targetBelow {
				for fumble := 0; fumble < 100 && len(e.undoStack) >= 1 && e.Score > 400; fumble++ {
					if !e.Undo() {
						break
					}
					mvReplay := e.ComputeHint()
					if mvReplay < 0 || !e.TapTile(mvReplay) {
						break
					}
					if e.Phase == PhaseComplete {
						if e.Score < targetBelow {
							chosen = -2
							break
						}
						continue
					}
					mvNext := e.ComputeHint()
					if mvNext < 0 {
						break
					}
					chosen = mvNext
					probe2 := e
					probe2.undoStack = nil
					probe2.TapTile(chosen)
					for stepFwd := 0; stepFwd < 8 && probe2.Phase != PhaseComplete && chosen >= 0; stepFwd++ {
						if !e.TapTile(chosen) {
							break
						}
						if e.Phase == PhaseComplete {
							chosen = -2
							break
						}
						chosen = e.ComputeHint()
						if chosen < 0 {
							break
						}
						probe2 = e
						probe2.undoStack = nil
						probe2.TapTile(chosen)
					}
					if chosen == -2 || (probe2.Phase == PhaseComplete && probe2.Score < targetBelow) {
						break
					}
				}
				if chosen == -2 || e.Phase == PhaseComplete {
					break
				}
			}
		}

		if chosen < 0 || !e.TapTile(chosen) {
			if len(e.undoStack) > 0 && rescueLoops < 24 {
				e.Undo()
				rescueLoops++
				continue
			}
			break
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
	}
}

// SimulateAIPlayerOnArtwork runs a profile on art with deterministic retry attempts
// to guarantee zero theoretical maxes and strict star-tier / ceiling invariants.
func SimulateAIPlayerOnArtwork(art ArtworkDef, boardKey string, profile AIPlayerProfile, refScore uint32) AIRunResult {
	base, bb := initBaseBoard(art)
	return simulateAIPlayerFromBase(&base, &bb, art, boardKey, profile, refScore, 0, false)
}

func simulateAIPlayerFromBase(
	base *Engine,
	bb *boardBitboards,
	art ArtworkDef,
	boardKey string,
	profile AIPlayerProfile,
	refScore uint32,
	maxScoreCap uint32,
	forceTwoStar bool,
) AIRunResult {
	ceiling := uint32(float64(refScore) * 0.88)
	if maxScoreCap > 0 && maxScoreCap < ceiling {
		ceiling = maxScoreCap
	}
	var bestFallback AIRunResult
	hasFallback := false
	hasValidFallback := false

	if profile.UserID == "ai-player-01" && !forceTwoStar {
		var bestValid AIRunResult
		hasValid := false
		for variant := 0; variant < 6; variant++ {
			res := simulateSingleAttempt(base, bb, art, boardKey, profile, refScore, 0, 0, false, variant)
			if res.Score == 0 {
				continue
			}
			validCeiling := (res.TrayUses >= 1 || res.UndoUsed >= 1) && res.Score <= ceiling
			if validCeiling && res.Stars == 3 {
				if !hasValid || res.Score > bestValid.Score {
					bestValid = res
					hasValid = true
				}
				if res.RefRatio >= 0.78 {
					return res
				}
			}
			if !hasFallback || (res.Score <= ceiling && res.Score > bestFallback.Score) || (!validCeiling && res.Score < bestFallback.Score && bestFallback.Score > ceiling) {
				bestFallback = res
				hasFallback = true
			}
		}
		if hasValid && bestValid.RefRatio >= 0.50 {
			return bestValid
		}
	}

	startAttempt := 0
	if profile.UserID == "ai-player-01" && !forceTwoStar {
		startAttempt = 1
	}
	for attempt := startAttempt; attempt < 5; attempt++ {
		tb := uint32(0)
		if maxScoreCap > 0 && (attempt >= 1 || !profile.AllowThreeStar || forceTwoStar || (profile.UserID == "ai-player-02" && art.Difficulty >= 6)) {
			tb = maxScoreCap + 1
		} else if attempt >= 4 && profile.UserID == "ai-player-01" {
			tb = ceiling + 1
		}
		res := simulateSingleAttempt(base, bb, art, boardKey, profile, refScore, attempt, tb, forceTwoStar, 0)
		if res.Score == 0 {
			continue
		}
		validCeiling := (res.TrayUses >= 1 || res.UndoUsed >= 1) && res.Score <= ceiling
		validStars := (profile.AllowThreeStar && !forceTwoStar) || res.Stars <= 2
		if forceTwoStar && res.Stars > 2 {
			validStars = false
		}
		minRatioOK := res.RefRatio >= profile.TargetRatioMin*0.75
		if profile.UserID == "ai-player-01" && res.Stars == 3 {
			// Any honest 3* play cleanly below 0.88 * DirectPerfectScore is ideal
			minRatioOK = res.RefRatio >= 0.50
		}

		if validCeiling && validStars && minRatioOK {
			return res
		}
		if validCeiling && validStars {
			if !hasValidFallback || res.Stars < bestFallback.Stars || (res.Stars == bestFallback.Stars && res.Score > bestFallback.Score && res.Score <= ceiling) {
				bestFallback = res
				hasFallback = true
				hasValidFallback = true
			}
		} else if !hasFallback || (res.Score <= ceiling && !hasValidFallback && res.Score < bestFallback.Score) {
			bestFallback = res
			hasFallback = true
		}
	}
	return bestFallback
}

// SimulateAllAIsForArtwork simulates all 10 AI players sequentially on a single board,
// guaranteeing zero theoretical maxes, strict Star-Tier Score Monotonicity
// (min(3* AI) > max(2* AI) > max(1* AI)), and ai-player-10 (MiloStitch) strictly #10.
func SimulateAllAIsForArtwork(art ArtworkDef, boardKey string) ([]AIRunResult, uint32) {
	base, bb := initBaseBoard(art)
	refScore := computeDirectPerfectScoreFromBase(&base)
	results := make([]AIRunResult, len(AIPlayerProfiles))

	// 1. Simulate 3*-eligible AIs (#1 Clara V., #2 Oskar L.) first so minThreeStar establishes a hard ceiling for 2* AIs
	results[0] = simulateAIPlayerFromBase(&base, &bb, art, boardKey, AIPlayerProfiles[0], refScore, 0, false)
	var oskarCap uint32
	if art.Difficulty >= 6 && results[0].Stars == 3 && results[0].Score > 1 {
		oskarCap = results[0].Score - 1
	}
	results[1] = simulateAIPlayerFromBase(&base, &bb, art, boardKey, AIPlayerProfiles[1], refScore, oskarCap, false)

	minThreeStar := uint32(math.MaxUint32)
	for i := 0; i < 2; i++ {
		if results[i].Stars == 3 && results[i].Score < minThreeStar {
			minThreeStar = results[i].Score
		}
	}

	twoStarCap := uint32(float64(refScore) * 0.72)
	if minThreeStar < math.MaxUint32 && minThreeStar > 1 && minThreeStar-1 < twoStarCap {
		twoStarCap = minThreeStar - 1
	}
	// If Oskar landed 2* above Clara's 3* on an easy board, re-run Oskar capped cleanly below minThreeStar
	if results[1].Stars == 2 && results[1].Score > twoStarCap {
		results[1] = simulateAIPlayerFromBase(&base, &bb, art, boardKey, AIPlayerProfiles[1], refScore, twoStarCap, true)
	}

	// 2. Simulate strict 2* pack (#3..#8) strictly below minThreeStar
	for i := 2; i <= 7; i++ {
		results[i] = simulateAIPlayerFromBase(&base, &bb, art, boardKey, AIPlayerProfiles[i], refScore, twoStarCap, false)
	}

	minTwoStar := uint32(math.MaxUint32)
	for i := 0; i <= 7; i++ {
		if results[i].Stars == 2 && results[i].Score < minTwoStar {
			minTwoStar = results[i].Score
		}
	}

	// 3. Simulate Bramwell (#9), capped below minTwoStar (or twoStarCap if no 2* yet)
	bramwellCap := twoStarCap
	if minTwoStar < math.MaxUint32 && minTwoStar > 1 && minTwoStar-1 < bramwellCap {
		bramwellCap = minTwoStar - 1
	}
	results[8] = simulateAIPlayerFromBase(&base, &bb, art, boardKey, AIPlayerProfiles[8], refScore, bramwellCap, false)

	minOtherScore := uint32(math.MaxUint32)
	for i := 0; i < len(AIPlayerProfiles)-1; i++ {
		if results[i].Score < minOtherScore {
			minOtherScore = results[i].Score
		}
	}
	// MiloStitch (#10) must sit strictly below every 3*, every 2*, and Bramwell
	miloTarget := minOtherScore
	if minTwoStar < miloTarget {
		miloTarget = minTwoStar
	}
	if minThreeStar < miloTarget {
		miloTarget = minThreeStar
	}

	// 4. Simulate MiloStitch (ai-player-10) preferring genuine 1* and strictly #10
	milo := AIPlayerProfiles[len(AIPlayerProfiles)-1]
	runMilo := func(target uint32) AIRunResult {
		var bestMilo AIRunResult
		hasMilo := false
		impossibleOneStar := base.QueueLen == 3 && countNonActiveBoardTiles(&base) <= base.HoopCount/3
		for attempt := 0; attempt < 4; attempt++ {
			res := simulateSingleAttempt(&base, &bb, art, boardKey, milo, refScore, attempt, target, false, 0)
			if res.Score == 0 {
				continue
			}
			if res.Score < target && (res.TrayUses >= 1 || res.UndoUsed >= 1) && res.Score <= uint32(float64(refScore)*0.88) {
				if !hasMilo || res.Stars < bestMilo.Stars || (res.Stars == bestMilo.Stars && res.Score > bestMilo.Score && res.Score < target) {
					bestMilo = res
					hasMilo = true
				}
				if (res.Stars == 1 || impossibleOneStar) && res.Score < target {
					break
				}
			} else if !hasMilo {
				bestMilo = res
				hasMilo = true
			}
		}
		return bestMilo
	}

	bestMilo := runMilo(miloTarget)

	// Zero-inversion safety fallback: if Bramwell hit 1* while MiloStitch stayed 2*, keep Bramwell <= 2* below twoStarCap
	if results[8].Stars == 1 && bestMilo.Stars >= 2 {
		results[8] = simulateAIPlayerFromBase(&base, &bb, art, boardKey, AIPlayerProfiles[8], refScore, twoStarCap, true)
		minOtherScore = uint32(math.MaxUint32)
		for i := 0; i < len(AIPlayerProfiles)-1; i++ {
			if results[i].Score < minOtherScore {
				minOtherScore = results[i].Score
			}
		}
		bestMilo = runMilo(minOtherScore)
	}

	results[len(AIPlayerProfiles)-1] = bestMilo
	return results, refScore
}
