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
// from average-to-bad 3-star ceiling (#1-#2) through 2-star majority (#3-#8) down to
// 1-star rock-bottom Hint Crutch (#10).
var AIPlayerProfiles = []AIPlayerProfile{
	{
		UserID:         "ai-player-01",
		DisplayName:    "Clara V.",
		AvatarColor:    "#e8245a",
		Personality:    "Methodical Weaver",
		Strategy:       "1-ply direct-first with spaced mid-streak tray drops near 3-star limit; skips early Hearts",
		AllowThreeStar: true,
		TargetRatioMin: 0.48,
		TargetRatioMax: 0.82,
	},
	{
		UserID:         "ai-player-02",
		DisplayName:    "Oskar L.",
		AvatarColor:    "#1fd1eb",
		Personality:    "Steady Artisan",
		Strategy:       "Single-color tunnel vision (Active[0] before Active[1]), low-3-star on easy/mid and 2-star on hard",
		AllowThreeStar: true,
		TargetRatioMin: 0.40,
		TargetRatioMax: 0.78,
	},
	{
		UserID:         "ai-player-03",
		DisplayName:    "Maren",
		AvatarColor:    "#ffd026",
		Personality:    "Edge Sweeper",
		Strategy:       "Peels outermost grid perimeter first, steadily churning tray into 2-star range",
		AllowThreeStar: false,
		TargetRatioMin: 0.34,
		TargetRatioMax: 0.72,
	},
	{
		UserID:         "ai-player-04",
		DisplayName:    "Kenji_P",
		AvatarColor:    "#2ad474",
		Personality:    "Heart Hunter",
		Strategy:       "Prioritizes freeing Hearts, Rainbows, and Locked vaults via tray digs",
		AllowThreeStar: false,
		TargetRatioMin: 0.30,
		TargetRatioMax: 0.70,
	},
	{
		UserID:         "ai-player-05",
		DisplayName:    "Sora.K",
		AvatarColor:    "#0aebff",
		Personality:    "Cascade Chaser",
		Strategy:       "Stages next-queued colors in tray to chase multi-pearl cascades",
		AllowThreeStar: false,
		TargetRatioMin: 0.28,
		TargetRatioMax: 0.68,
	},
	{
		UserID:         "ai-player-06",
		DisplayName:    "Tessa B.",
		AvatarColor:    "#a855f7",
		Personality:    "Second-Thought",
		Strategy:       "Impulsive central taps with frequent mid-board Undo backtracking",
		AllowThreeStar: false,
		TargetRatioMin: 0.24,
		TargetRatioMax: 0.64,
	},
	{
		UserID:         "ai-player-07",
		DisplayName:    "Dario F.",
		AvatarColor:    "#ff7b29",
		Personality:    "Top-Down Scanner",
		Strategy:       "Strict row-major reading-order scan dropping top blockers before bottom matches",
		AllowThreeStar: false,
		TargetRatioMin: 0.20,
		TargetRatioMax: 0.60,
	},
	{
		UserID:         "ai-player-08",
		DisplayName:    "Nadia R.",
		AvatarColor:    "#ff1a94",
		Personality:    "Cautious Nudge",
		Strategy:       "Plays safe outer stitches and relies on periodic Hints when unsure",
		AllowThreeStar: false,
		TargetRatioMin: 0.16,
		TargetRatioMax: 0.56,
	},
	{
		UserID:         "ai-player-09",
		DisplayName:    "Bramwell",
		AvatarColor:    "#39ff7e",
		Personality:    "Chaotic Dabbler",
		Strategy:       "Heavy tray churn with tiny streaks, panic Undos, and rescue Hints",
		AllowThreeStar: false,
		TargetRatioMin: 0.22,
		TargetRatioMax: 0.50,
	},
	{
		UserID:         "ai-player-10",
		DisplayName:    "MiloStitch",
		AvatarColor:    "#f5c233",
		Personality:    "Hint Crutch",
		Strategy:       "Solves exclusively via ComputeHint while dropping safe pearls to break streaks (rock bottom)",
		AllowThreeStar: false,
		TargetRatioMin: 0.02,
		TargetRatioMax: 0.42,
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

// pickFirstVerified ranks candidates descending by scoreFn and returns the FIRST one
// confirmed solvable within maxTrayUses (so we typically run 1 solver check instead of N!).
func pickFirstVerified(
	e *Engine,
	bb *boardBitboards,
	cands []int,
	maxTrayUses int,
	budget int,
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
	if maxCheck > 5 {
		maxCheck = 5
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

func initBaseBoard(art ArtworkDef) (Engine, boardBitboards) {
	var base Engine
	base.SetTimeOfDayHours(12.5)
	base.LoadCustomLevelWithArt(art)
	bb := buildBoardBitboards(base.Tiles[:base.TileCount])
	return base, bb
}

// ComputeOptimalRefScore simulates a clean minimum-tray 3-star solve (zero hints, zero undos,
// preferring early Hearts) to measure each board's true empirical optimal score.
func ComputeOptimalRefScore(art ArtworkDef) uint32 {
	base, bb := initBaseBoard(art)
	return computeOptimalRefScoreFromBase(&base, &bb)
}

func computeOptimalRefScoreFromBase(base *Engine, bb *boardBitboards) uint32 {
	e := *base
	e.undoStack = nil
	starLimit := ThreeStarTrayLimit(e.HoopCount)

	for step := 0; step < 128 && e.Phase != PhaseComplete; step++ {
		st := engineSolverState(&e)
		direct, tray := collectPlayableMoves(&e, bb, &st)

		directScore := func(mv int) int {
			rank := 1000
			if e.Tiles[mv].IsHeart || e.Tiles[mv].Special == SpecialHeart {
				rank += 200
			}
			if e.Tiles[mv].Special == SpecialRainbow {
				rank -= 50
			}
			nextMask := st.aliveMask &^ (uint64(1) << uint(mv))
			rev := bb.revRay[mv] & nextMask
			rank += bits.OnesCount64(rev) * 15
			return rank
		}

		// Try keeping current tray count first, then +1, +2, then starLimit so RefScore stays near true optimal
		chosen := pickFirstVerified(&e, bb, direct, e.TrayUses, 2500, directScore)
		if chosen < 0 && e.TrayUses+1 <= starLimit {
			chosen = pickFirstVerified(&e, bb, direct, e.TrayUses+1, 2500, directScore)
		}
		if chosen < 0 && e.TrayUses+2 <= starLimit {
			chosen = pickFirstVerified(&e, bb, direct, e.TrayUses+2, 2500, directScore)
		}
		if chosen < 0 && e.TrayUses < starLimit {
			chosen = pickFirstVerified(&e, bb, direct, starLimit, 2500, directScore)
		}
		if chosen < 0 && e.TrayUses < starLimit {
			if e.TrayUses+1 <= starLimit {
				chosen = pickFirstVerified(&e, bb, tray, e.TrayUses+1, 3000, func(mv int) int {
					return scoreTrayCandidateBB(e.Tiles[:e.TileCount], bb, &st, mv)
				})
			}
			if chosen < 0 {
				chosen = pickFirstVerified(&e, bb, tray, starLimit, 3000, func(mv int) int {
					return scoreTrayCandidateBB(e.Tiles[:e.TileCount], bb, &st, mv)
				})
			}
		}
		if chosen < 0 {
			_, mv := canSolveFromEngine(&e, bb, starLimit, 14000)
			if mv < 0 {
				_, mv = canSolveFromEngine(&e, bb, -1, 18000)
			}
			chosen = mv
		}
		if chosen < 0 || !e.TapTile(chosen) {
			break
		}
	}
	if e.Phase != PhaseComplete || e.Score == 0 {
		return 10_000
	}
	return e.Score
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
// When targetBelow > 0 (used for MiloStitch rock-bottom), the AI performs legal Undo+ComputeHint fumbles
// before the final pearl if needed so its real Engine score finishes strictly below targetBelow.
func simulateSingleAttempt(
	base *Engine,
	bb *boardBitboards,
	art ArtworkDef,
	boardKey string,
	profile AIPlayerProfile,
	refScore uint32,
	attempt int,
	targetBelow uint32,
) AIRunResult {
	e := *base
	e.undoStack = nil
	rng := newPRNG(boardHash(boardKey, uint32(attempt*131+17)) ^ uint32(len(profile.UserID)*7919))
	starLimit := ThreeStarTrayLimit(e.HoopCount)
	twoStarLimit := e.HoopCount / 3

	// Per-personality target tray budget
	desiredTrayMin := 1
	desiredTrayMax := starLimit
	switch profile.UserID {
	case "ai-player-01": // Clara V. — average-to-bad 3* (2* fallback on extreme Hardcore if 3* exceeds 0.85*Ref)
		desiredTrayMin = maxInt(1, starLimit)
		if attempt == 0 && e.HoopCount >= 24 {
			desiredTrayMin = maxInt(1, (starLimit*85)/100)
		}
		if attempt >= 2 {
			// On extreme boards where 3* cascades still hit >85% of RefScore, step into low 2* tray churn
			desiredTrayMin = minInt(twoStarLimit, starLimit+attempt)
		}
		desiredTrayMax = maxInt(desiredTrayMin, starLimit)
		if attempt >= 2 {
			desiredTrayMax = twoStarLimit
		}
	case "ai-player-02": // Oskar L. — low 3* on diff<=4, 2* on diff>=5
		if art.Difficulty <= 4 && !art.NoBlockers && attempt < 2 {
			desiredTrayMin = maxInt(1, starLimit)
			desiredTrayMax = maxInt(1, starLimit)
		} else if art.NoBlockers && attempt < 2 {
			desiredTrayMin = maxInt(2, starLimit)
			desiredTrayMax = maxInt(2, starLimit)
		} else {
			desiredTrayMin = minInt(twoStarLimit, starLimit+1+maxInt(0, (twoStarLimit-starLimit-1)/2)+attempt)
			desiredTrayMax = maxInt(desiredTrayMin, twoStarLimit)
		}
	case "ai-player-03", "ai-player-04", "ai-player-05", "ai-player-06", "ai-player-07":
		// Strict 2-star range: > starLimit and <= twoStarLimit (use full 2-star tray allowance on retry)
		if attempt == 0 {
			desiredTrayMin = minInt(twoStarLimit, starLimit+1+maxInt(0, (twoStarLimit-starLimit-1)/2))
		} else {
			desiredTrayMin = maxInt(minInt(twoStarLimit, starLimit+1), twoStarLimit)
		}
		desiredTrayMax = maxInt(desiredTrayMin, twoStarLimit)
	case "ai-player-08": // Nadia R. — 2* (occasional 1* on Hardcore)
		if art.Difficulty >= 12 {
			desiredTrayMin = twoStarLimit + 1 + attempt
			desiredTrayMax = e.HoopCount
		} else if attempt == 0 {
			desiredTrayMin = minInt(twoStarLimit, starLimit+1+maxInt(0, (twoStarLimit-starLimit-1)/2))
			desiredTrayMax = maxInt(desiredTrayMin, twoStarLimit)
		} else {
			desiredTrayMin = maxInt(minInt(twoStarLimit, starLimit+1), twoStarLimit)
			desiredTrayMax = maxInt(desiredTrayMin, twoStarLimit)
		}
	case "ai-player-09": // Bramwell — 1* target (tray > twoStarLimit)
		desiredTrayMin = twoStarLimit + 1
		desiredTrayMax = e.HoopCount
	case "ai-player-10": // MiloStitch — Rock-bottom 1* Hint Crutch
		desiredTrayMin = twoStarLimit + 1
		desiredTrayMax = e.HoopCount
	}

	undoCap := 0
	targetHints := 0
	switch profile.UserID {
	case "ai-player-01":
		if attempt >= 2 {
			undoCap = 6 + attempt*3
		}
	case "ai-player-02":
		if art.Difficulty >= 5 || attempt >= 2 {
			undoCap = 4 + attempt*3
		}
	case "ai-player-03", "ai-player-04", "ai-player-05":
		if attempt >= 1 {
			undoCap = 6 + attempt*4
		}
	case "ai-player-06":
		undoCap = 3 + rng.intn(2) + attempt*4
	case "ai-player-07":
		undoCap = 1 + attempt*4
		targetHints = 1
	case "ai-player-08":
		undoCap = 2 + attempt*4
		targetHints = 3 + minInt(4, e.HoopCount/12)
	case "ai-player-09":
		undoCap = 3 + e.HoopCount/12 + attempt*4
		targetHints = 2 + e.HoopCount/12 + attempt*2
	case "ai-player-10":
		undoCap = 6 + attempt*3
		targetHints = e.HoopCount + 20
	}

	streakCap := 99
	switch profile.UserID {
	case "ai-player-01":
		streakCap = 4
		if attempt >= 2 {
			streakCap = 2
		} else if e.HoopCount <= 20 {
			streakCap = 3
		}
	case "ai-player-02":
		streakCap = 3 + (attempt % 2)
	case "ai-player-03", "ai-player-04", "ai-player-05":
		streakCap = 2
	case "ai-player-06", "ai-player-07", "ai-player-08":
		streakCap = 2
	case "ai-player-09":
		streakCap = 1
	case "ai-player-10":
		streakCap = 1
	}

	// For non-3* profiles on small 3-color boards, remember we cannot exceed total non-active tiles.
	if !profile.AllowThreeStar && e.QueueLen == 3 {
		maxPossible := countNonActiveBoardTiles(&e)
		if desiredTrayMin > maxPossible {
			desiredTrayMin = maxPossible
		}
	}

	rescueLoops := 0
	lastUndoStep := -10
	for step := 0; step < 320 && e.Phase != PhaseComplete; step++ {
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
		// Avoid trapping ourselves on non-active shortage near end of color phase
		nonActiveLeft := countNonActiveBoardTiles(&e)

		// For 2-star profiles on retry attempts, break long late streaks with an honest mid-board Undo
		if !profile.AllowThreeStar && undoCap > 0 && e.UndoUsed < undoCap && step-lastUndoStep >= 3 && len(e.undoStack) >= 2 && rem >= 3 && e.Score >= 600 && attempt >= 1 && int(e.Streak) >= 3 {
			e.Undo()
			lastUndoStep = step
			continue
		}

		// If a non-3* profile is about to finish with TrayUses <= starLimit & 0 undos/hints,
		// perform one honest Undo check so it never accidentally claims 3* on uneven 3-color boards.
		if !profile.AllowThreeStar && rem <= 3 && e.TrayUses <= starLimit && e.UndoUsed == 0 && e.HintsUsed == 0 && len(e.undoStack) >= 1 && attempt > 0 {
			e.Undo()
			lastUndoStep = step
			continue
		}

		switch profile.UserID {
		case "ai-player-01":
			// Clara V.: Space safe tray drops evenly across the entire board so late 12x streaks stay broken!
			if undoCap > 0 && e.UndoUsed < undoCap && step-lastUndoStep >= 5 && len(e.undoStack) >= 2 && rem >= 4 && e.Score >= 800 && int(e.Streak) >= 5 {
				e.Undo()
				lastUndoStep = step
				continue
			}
			pearlsDone := e.HoopCount - rem
			paceTarget := ((e.TrayUses + 1) * e.HoopCount) / (desiredTrayMin + 1)
			budgetTray := desiredTrayMax
			wantTrayNow := needMoreTray && len(tray) > 0 && e.TrayLen < TrayCapacity-1 &&
				((pearlsDone >= paceTarget && int(e.Streak) >= streakCap) || nonActiveLeft <= (desiredTrayMin-e.TrayUses)+1)
			if wantTrayNow {
				chosen = pickFirstVerified(&e, bb, tray, budgetTray, 4500, func(idx int) int {
					// Prefer far-queued colors so tray drops genuinely break streaks rather than cascading immediately
					sc := rng.intn(6) + st.queueDistance(e.Tiles[idx].Color)*12
					if e.Tiles[idx].IsHeart || e.Tiles[idx].Special == SpecialHeart {
						sc -= 20
					}
					return sc
				})
			}
			if chosen < 0 && len(direct) > 0 {
				chosen = pickFirstVerified(&e, bb, direct, budgetTray, 4000, func(idx int) int {
					sc := rng.intn(8) + activeColorDelayPenalty(&e, idx, needMoreTray)
					if e.Tiles[idx].IsHeart || e.Tiles[idx].Special == SpecialHeart {
						sc -= 35
					}
					if e.Tiles[idx].Special == SpecialRainbow {
						sc -= 15
					}
					return sc
				})
			}
			if chosen < 0 && len(tray) > 0 {
				chosen = pickFirstVerified(&e, bb, tray, budgetTray, 5000, func(idx int) int {
					return scoreTrayCandidateBB(e.Tiles[:e.TileCount], bb, &st, idx) + rng.intn(4)
				})
			}

		case "ai-player-02":
			budgetTray := desiredTrayMax
			if !profile.AllowThreeStar || art.Difficulty >= 5 || attempt >= 2 {
				budgetTray = twoStarLimit
			}
			if undoCap > 0 && e.UndoUsed < undoCap && step-lastUndoStep >= 5 && len(e.undoStack) >= 2 && rem >= 4 && e.Score >= 800 && int(e.Streak) >= 5 {
				e.Undo()
				lastUndoStep = step
				continue
			}
			pearlsDone := e.HoopCount - rem
			paceTarget := ((e.TrayUses + 1) * e.HoopCount) / (desiredTrayMin + 1)
			wantTrayNow := needMoreTray && len(tray) > 0 && e.TrayLen < TrayCapacity-1 &&
				((pearlsDone >= paceTarget && int(e.Streak) >= streakCap) || nonActiveLeft <= (desiredTrayMin-e.TrayUses)+1)
			if wantTrayNow {
				chosen = pickFirstVerified(&e, bb, tray, budgetTray, 4000, func(idx int) int {
					return st.queueDistance(e.Tiles[idx].Color)*12 + rng.intn(8)
				})
			}
			if chosen < 0 && len(direct) > 0 {
				chosen = pickFirstVerified(&e, bb, direct, budgetTray, 4000, func(idx int) int {
					sc := rng.intn(6) + activeColorDelayPenalty(&e, idx, needMoreTray)
					if e.Active[0] >= 0 && int(e.Tiles[idx].Color) == e.Active[0] && e.Tiles[idx].Special != SpecialRainbow {
						sc += 40
					}
					if e.Tiles[idx].IsHeart || e.Tiles[idx].Special == SpecialHeart {
						sc -= 25
					}
					if e.Tiles[idx].Special == SpecialRainbow {
						sc -= 20
					}
					return sc
				})
			}
			if chosen < 0 && len(tray) > 0 {
				chosen = pickFirstVerified(&e, bb, tray, budgetTray, 4500, func(idx int) int {
					return scoreTrayCandidateBB(e.Tiles[:e.TileCount], bb, &st, idx) + rng.intn(6)
				})
			}

		case "ai-player-03":
			budgetTray := twoStarLimit
			wantTray := needMoreTray && len(tray) > 0 && e.TrayLen < TrayCapacity &&
				(e.TrayLen < TrayCapacity-1 || len(direct) > 0) &&
				(int(e.Streak) >= streakCap || nonActiveLeft <= (desiredTrayMin-e.TrayUses)+1 || len(direct) == 0)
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
				(int(e.Streak) >= streakCap || nonActiveLeft <= (desiredTrayMin-e.TrayUses)+1 || len(direct) == 0)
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
				(int(e.Streak) >= streakCap || nonActiveLeft <= (desiredTrayMin-e.TrayUses)+1 || len(direct) == 0)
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
				continue
			}
			wantTray := needMoreTray && len(tray) > 0 && e.TrayLen < TrayCapacity &&
				(e.TrayLen < TrayCapacity-1 || len(direct) > 0) &&
				(int(e.Streak) >= streakCap || nonActiveLeft <= (desiredTrayMin-e.TrayUses)+1 || len(direct) == 0)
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
				(int(e.Streak) >= streakCap || nonActiveLeft <= (desiredTrayMin-e.TrayUses)+1 || len(direct) == 0)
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
				(int(e.Streak) >= streakCap || nonActiveLeft <= (desiredTrayMin-e.TrayUses)+1 || len(direct) == 0)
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
			// Churn past twoStarLimit actively using near-queued colors so tray drains & refills instead of clogging!
			wantChurn := len(tray) > 0 && e.TrayLen < TrayCapacity &&
				(e.TrayLen < TrayCapacity-1 || len(direct) > 0) &&
				(e.TrayUses <= twoStarLimit+2 || int(e.Streak) >= streakCap)
			if wantChurn {
				chosen = pickFirstVerified(&e, bb, tray, -1, 3000, func(idx int) int {
					qd := st.queueDistance(e.Tiles[idx].Color)
					if qd < 0 {
						qd = 9
					}
					return (10-qd)*20 + rng.intn(10)
				})
			}
			if chosen < 0 && e.HintsUsed < targetHints && e.Score >= 350 && step%4 == 1 {
				mv := e.ComputeHint()
				if mv >= 0 {
					chosen = mv
				}
			}
			if chosen < 0 && len(direct) > 0 {
				chosen = pickFirstVerified(&e, bb, direct, -1, 3000, func(idx int) int {
					sc := rng.intn(20) + activeColorDelayPenalty(&e, idx, e.TrayUses <= twoStarLimit+1)
					if e.Tiles[idx].IsHeart || e.Tiles[idx].Special == SpecialHeart {
						sc -= 50
					}
					return sc
				})
			}
			if chosen < 0 && len(tray) > 0 {
				chosen = pickFirstVerified(&e, bb, tray, -1, 3500, func(idx int) int {
					qd := st.queueDistance(e.Tiles[idx].Color)
					if qd < 0 {
						qd = 9
					}
					return (10-qd)*20 + rng.intn(10)
				})
			}

		case "ai-player-10":
			// MiloStitch (Hint Crutch — Rock Bottom):
			// Solves every real stitch via ComputeHint() while aggressively dropping near-queued non-active pearls
			// so the tray drains & refills past twoStarLimit (1*), keeping streaks broken at 0..1!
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
				(e.TrayUses <= twoStarLimit+2 || int(e.Streak) >= streakCap)
			if wantClumsyTray {
				chosen = pickFirstVerified(&e, bb, tray, -1, 3000, func(idx int) int {
					sc := rng.intn(10)
					if e.Tiles[idx].IsHeart || e.Tiles[idx].Special == SpecialHeart {
						sc -= 30
					}
					qd := st.queueDistance(e.Tiles[idx].Color)
					if qd >= 0 {
						sc += (8 - qd) * 20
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
						continue
					}
				}
			}
		}

		if e.Phase == PhaseComplete || chosen == -2 {
			break
		}

		if chosen < 0 {
			okAny, mv := canSolveFromEngine(&e, bb, -1, 14000)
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
	return simulateAIPlayerFromBase(&base, &bb, art, boardKey, profile, refScore)
}

func simulateAIPlayerFromBase(
	base *Engine,
	bb *boardBitboards,
	art ArtworkDef,
	boardKey string,
	profile AIPlayerProfile,
	refScore uint32,
) AIRunResult {
	ceiling := uint32(float64(refScore) * 0.85)
	targetCap := uint32(float64(refScore) * 0.80)
	var bestFallback AIRunResult
	hasFallback := false
	hasValidFallback := false

	for attempt := 0; attempt < 4; attempt++ {
		tb := uint32(0)
		if attempt >= 2 {
			tb = targetCap
		}
		res := simulateSingleAttempt(base, bb, art, boardKey, profile, refScore, attempt, tb)
		if res.Score == 0 {
			continue
		}
		validCeiling := (res.TrayUses >= 1 || res.UndoUsed >= 1) && res.Score <= ceiling
		validStars := profile.AllowThreeStar || res.Stars <= 2
		inTargetRange := res.RefRatio >= profile.TargetRatioMin*0.85 && res.RefRatio <= profile.TargetRatioMax*1.05

		if validCeiling && validStars && (inTargetRange || (attempt == 0 && res.RefRatio >= 0.20)) {
			return res
		}
		if validCeiling && validStars {
			if !hasValidFallback || res.Stars < bestFallback.Stars || (res.Stars == bestFallback.Stars && res.Score < bestFallback.Score) {
				bestFallback = res
				hasFallback = true
				hasValidFallback = true
			}
		} else if !hasFallback {
			bestFallback = res
			hasFallback = true
		}
	}
	return bestFallback
}

// SimulateAllAIsForArtwork simulates all 10 AI players sequentially on a single board
// and guarantees ai-player-10 (MiloStitch) is strictly #10 (lowest score, > 0).
func SimulateAllAIsForArtwork(art ArtworkDef, boardKey string) ([]AIRunResult, uint32) {
	base, bb := initBaseBoard(art)
	refScore := computeOptimalRefScoreFromBase(&base, &bb)
	results := make([]AIRunResult, len(AIPlayerProfiles))
	minOtherScore := uint32(math.MaxUint32)

	for i := 0; i < len(AIPlayerProfiles)-1; i++ {
		res := simulateAIPlayerFromBase(&base, &bb, art, boardKey, AIPlayerProfiles[i], refScore)
		results[i] = res
		if res.Score < minOtherScore {
			minOtherScore = res.Score
		}
	}

	// Simulate MiloStitch (ai-player-10) and ensure strictly lowest score (> 0)
	milo := AIPlayerProfiles[len(AIPlayerProfiles)-1]
	var bestMilo AIRunResult
	hasMilo := false
	impossibleOneStar := base.QueueLen == 3 && countNonActiveBoardTiles(&base) <= base.HoopCount/3
	for attempt := 0; attempt < 2; attempt++ {
		res := simulateSingleAttempt(&base, &bb, art, boardKey, milo, refScore, attempt, minOtherScore)
		if res.Score == 0 {
			continue
		}
		if res.Score < minOtherScore && (res.TrayUses >= 1 || res.UndoUsed >= 1) && res.Score <= uint32(float64(refScore)*0.85) {
			if !hasMilo || res.Stars < bestMilo.Stars || (res.Stars == bestMilo.Stars && res.Score > bestMilo.Score && res.Score < minOtherScore) {
				bestMilo = res
				hasMilo = true
			}
			if (res.Stars == 1 || impossibleOneStar) && res.Score < minOtherScore {
				break
			}
		} else if !hasMilo {
			bestMilo = res
			hasMilo = true
		}
	}
	results[len(AIPlayerProfiles)-1] = bestMilo
	return results, refScore
}
