//go:build !tinygo

package sim

import "math/bits"

// playForThreeStars verifies that the currently loaded board is 100% 3-star achievable under the
// v4.0.0 score-based star thresholds (Score >= Star3Threshold). It replays the board with up to
// four escalating solve strategies — calling reset() before each attempt — and returns the first
// mode that earns 3★:
//
//	0: plain tray-budget solver (any winning path within ThreeStarTrayLimit)
//	1: Heart-prioritized direct-first solver (banks the decaying +2,000 → +200 Heart bonus early)
//	2: direct-first solver with low-index tie-breaks (avoids trapping streak runs)
//	3: score-aware front-loading: banks tray drops while the streak is 0 (a drop resets the streak,
//	   so it is nearly free before the multiplier ramps up), then plays direct moves Heart-first
//
// Returns -1 when no strategy reaches 3★.
func playForThreeStars(e *Engine, reset func()) int {
	starLimit := ThreeStarTrayLimit(e.HoopCount)
	for mode := 0; mode < 4; mode++ {
		reset()
		playWithThreeStarMode(e, mode, starLimit)
		if e.Phase == PhaseComplete && e.Stars == 3 {
			return mode
		}
	}
	return -1
}

// playWithThreeStarMode plays the currently loaded board with the given solve mode until the board
// completes or no winning move is found, then settles all in-flight animations.
func playWithThreeStarMode(e *Engine, mode int, starLimit int) {
	bb := buildBoardBitboards(e.Tiles[:e.TileCount])
	for step := 0; step < 96 && e.Phase != PhaseComplete; step++ {
		mv := pickThreeStarMove(e, &bb, mode, starLimit)
		if mv < 0 || !e.TapTile(mv) {
			break
		}
	}
	for i := 0; i < 260; i++ {
		e.Step(FixedDT)
	}
}

// pickThreeStarMove returns the next verified winning move for the given solve mode, or -1.
func pickThreeStarMove(e *Engine, bb *boardBitboards, mode int, starLimit int) int {
	st := engineSolverState(e)
	tiles := e.Tiles[:e.TileCount]
	mv := -1
	switch mode {
	case 0:
		if ok, found := solveWithTrayBudget(tiles, e.GridCols, e.GridRows, st, starLimit, 20000); ok {
			mv = found
		}
	case 1:
		var heartCands, directCands []int
		m := st.aliveMask
		for m != 0 {
			i := bits.TrailingZeros64(m)
			m &= m - 1
			if !isPlayableBB(tiles, bb, st.aliveMask, i) {
				continue
			}
			if e.Tiles[i].Special != SpecialRainbow && !st.isActiveColor(e.Tiles[i].Color) {
				continue
			}
			if e.Tiles[i].Special == SpecialHeart {
				heartCands = append(heartCands, i)
			} else {
				directCands = append(directCands, i)
			}
		}
		directCands = append(heartCands, directCands...)
		for extra := 0; extra <= starLimit-e.TrayUses && mv < 0; extra++ {
			for _, i := range directCands {
				next := st
				if !next.applyTap(i, e.Tiles[i].Color, e.Tiles[i].Special == SpecialRainbow) {
					continue
				}
				if ok, _, _ := solveWithTrayBudgetBB(tiles, bb, next, e.TrayUses+extra, 20000); ok {
					mv = i
					break
				}
			}
		}
		if mv < 0 {
			if ok, hintMv, _ := solveOptimalHint(tiles, e.GridCols, e.GridRows, st); ok {
				mv = hintMv
			}
		}
	case 2:
		// Direct-first with low-index tie-breaks to avoid trapping streak runs.
		bestMv := -1
		bestPri := -1 << 30
		m := st.aliveMask
		for m != 0 {
			i := bits.TrailingZeros64(m)
			m &= m - 1
			if !isPlayableBB(tiles, bb, st.aliveMask, i) {
				continue
			}
			next := st
			isDirect := e.Tiles[i].Special == SpecialRainbow || st.isActiveColor(e.Tiles[i].Color)
			if !next.applyTap(i, e.Tiles[i].Color, e.Tiles[i].Special == SpecialRainbow) {
				continue
			}
			if !isDirect && next.trayUses > starLimit {
				continue
			}
			if ok, _, _ := solveWithTrayBudgetBB(tiles, bb, next, starLimit, 20000); ok {
				pri := -i * 100
				if isDirect {
					pri += 10000
				}
				if e.Tiles[i].Special == SpecialHeart {
					pri += 5000
				}
				if pri > bestPri {
					bestPri = pri
					bestMv = i
				}
			}
		}
		if bestMv >= 0 {
			mv = bestMv
		} else if ok, hintMv, _ := solveOptimalHint(tiles, e.GridCols, e.GridRows, st); ok {
			mv = hintMv
		}
	default:
		// Score-aware front-loading: a tray drop resets the streak, so while Streak == 0 (board start or
		// directly after another drop) every verified tray drop is nearly free and opens up longer
		// uninterrupted direct runs once the multiplier ramps up.
		if e.Streak == 0 && e.TrayLen < TrayCapacity {
			best, bestSc := -1, -1<<30
			m := st.aliveMask
			for m != 0 {
				i := bits.TrailingZeros64(m)
				m &= m - 1
				if !isPlayableBB(tiles, bb, st.aliveMask, i) {
					continue
				}
				isRain := e.Tiles[i].Special == SpecialRainbow
				if isRain || st.isActiveColor(e.Tiles[i].Color) {
					continue
				}
				sc := scoreTrayCandidateBB(tiles, bb, &st, i)
				if sc <= bestSc {
					continue
				}
				next := st
				if !next.applyTap(i, e.Tiles[i].Color, false) {
					continue
				}
				if ok, _, _ := solveWithTrayBudgetBB(tiles, bb, next, -1, 20000); ok {
					best, bestSc = i, sc
				}
			}
			mv = best
		}
		if mv < 0 {
			var heartCands, directCands []int
			m := st.aliveMask
			for m != 0 {
				i := bits.TrailingZeros64(m)
				m &= m - 1
				if !isPlayableBB(tiles, bb, st.aliveMask, i) {
					continue
				}
				if e.Tiles[i].Special != SpecialRainbow && !st.isActiveColor(e.Tiles[i].Color) {
					continue
				}
				if e.Tiles[i].Special == SpecialHeart {
					heartCands = append(heartCands, i)
				} else {
					directCands = append(directCands, i)
				}
			}
			for _, i := range append(heartCands, directCands...) {
				next := st
				if !next.applyTap(i, e.Tiles[i].Color, e.Tiles[i].Special == SpecialRainbow) {
					continue
				}
				if ok, _, _ := solveWithTrayBudgetBB(tiles, bb, next, -1, 20000); ok {
					mv = i
					break
				}
			}
		}
		if mv < 0 {
			if ok, hintMv, _ := solveOptimalHint(tiles, e.GridCols, e.GridRows, st); ok {
				mv = hintMv
			}
		}
	}
	return mv
}
