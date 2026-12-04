package main

import (
	"flag"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/patrickdomnick/pearl-loom/sim"
)

func computeLevelMaxScore(art sim.ArtworkDef) uint32 {
	pearls := len(art.Stitches)
	if pearls < 12 {
		pearls = 12
	}
	var seen [sim.NumColors]bool
	var layers [sim.MaxLayers]bool
	for _, s := range art.Stitches {
		if int(s.Color) < sim.NumColors {
			seen[s.Color] = true
		}
		if int(s.Layer) < sim.MaxLayers {
			layers[s.Layer] = true
		}
	}
	colors := 0
	for _, ok := range seen {
		if ok {
			colors++
		}
	}
	if colors == 0 {
		colors = 4
	}
	layerCnt := 0
	for _, ok := range layers {
		if ok {
			layerCnt++
		}
	}
	if layerCnt == 0 {
		layerCnt = 3
	}

	multSum := 0
	for i := 1; i <= pearls; i++ {
		m := 1 + i
		if m > 12 {
			m = 12
		}
		multSum += m
	}
	rawMax := 125*multSum + colors*500 + layerCnt*750 + 2250 + art.MaxHearts*2000 + art.MaxRainbows*250
	// Matches scripts/export-leaderboard-sql.mjs ceil((rawMax * 1.2) / 100) * 100
	scaled := (rawMax*120 + 99) / 100
	return uint32(((scaled + 99) / 100) * 100)
}

func sqlEscape(s string) string {
	return strings.ReplaceAll(s, "'", "''")
}

func deterministicTimestamp(baseMs int64, boardIdx int, aiIdx int) int64 {
	// Spread realistic completion times over late Nov / early Dec 2026
	h := uint32(boardIdx*2654435761) ^ uint32((aiIdx+1)*2246822519)
	h ^= h >> 16
	offsetMs := int64(h%604_800_000) + int64(aiIdx)*137_000
	return baseMs - offsetMs
}

func main() {
	eventYear := flag.Int("event-year", 2026, "Seasonal event edition year (e.g. 2026)")
	outPath := flag.String("out", "../workers/leaderboard/seed-ai-players.sql", "Output SQL seed file path")
	flag.Parse()

	start := time.Now()

	type boardSpec struct {
		key string
		art sim.ArtworkDef
	}
	boards := make([]boardSpec, 0, len(sim.CuratedArtworks)+32)
	for _, art := range sim.CuratedArtworks {
		boards = append(boards, boardSpec{
			key: fmt.Sprintf("curated:%d", art.ID),
			art: art,
		})
	}
	for _, ev := range sim.SeasonalEvents {
		for _, art := range ev.Artworks {
			boards = append(boards, boardSpec{
				key: fmt.Sprintf("event:%s-%d:%d", ev.ID, *eventYear, art.ID),
				art: art,
			})
		}
	}

	type aiStats struct {
		stars       [4]int
		runs        int
		minRatio    float64
		maxRatio    float64
		sumRatio    float64
		sumHints    int
		sumUndos    int
		sumTrayUses int
	}
	stats := make([]aiStats, len(sim.AIPlayerProfiles))
	for i := range stats {
		stats[i].minRatio = 99.0
	}

	allRows := make([]sim.AIRunResult, 0, len(boards)*len(sim.AIPlayerProfiles))
	var violations []string
	var deviations []string
	totalStars := [4]int{}

	for bIdx, b := range boards {
		if (bIdx+1)%25 == 0 || bIdx == len(boards)-1 {
			fmt.Printf("  [%d/%d] %s (%s)\n", bIdx+1, len(boards), b.key, time.Since(start).Round(time.Millisecond))
		}
		results, refScore := sim.SimulateAllAIsForArtwork(b.art, b.key)
		maxBound := computeLevelMaxScore(b.art)
		pearls := len(b.art.Stitches)

		pippin := results[len(results)-1]
		pippinScore := pippin.Score
		minOther := ^uint32(0)
		maxTwoStar := uint32(0)
		minThreeStar := ^uint32(0)
		maxOneStar := uint32(0)
		minTwoStar := ^uint32(0)
		star2, star3 := sim.ComputeStarThresholdsFromDirectPerfect(refScore)

		for i, res := range results {
			allRows = append(allRows, res)
			st := &stats[i]
			st.runs++
			st.stars[res.Stars]++
			totalStars[res.Stars]++
			if res.RefRatio < st.minRatio {
				st.minRatio = res.RefRatio
			}
			if res.RefRatio > st.maxRatio {
				st.maxRatio = res.RefRatio
			}
			st.sumRatio += res.RefRatio
			st.sumHints += res.HintsUsed
			st.sumUndos += res.UndoUsed
			st.sumTrayUses += res.TrayUses

			if res.Score == 0 || res.Score > maxBound {
				violations = append(violations, fmt.Sprintf("%s %s: score %d out of bounds (max %d)", b.key, res.UserID, res.Score, maxBound))
			}
			if res.TrayUses < 1 && res.UndoUsed < 1 {
				violations = append(violations, fmt.Sprintf("%s %s: TrayUses=0 & UndoUsed=0 (theoretical max risk!)", b.key, res.UserID))
			}
			if res.RefRatio > 0.895 {
				violations = append(violations, fmt.Sprintf("%s %s: RefRatio=%.3f > 0.895 (score=%d, ref=%d)", b.key, res.UserID, res.RefRatio, res.Score, refScore))
			}
			if i == 0 && res.Stars != 3 {
				violations = append(violations, fmt.Sprintf("%s %s: expected Linnea M. to earn 3*, got %d* (score=%d < star3=%d)", b.key, res.UserID, res.Stars, res.Score, star3))
			}
			if i >= 1 && i <= 3 && res.Stars != 2 {
				violations = append(violations, fmt.Sprintf("%s %s: expected 2* (score=%d in [%d..%d]), got %d*", b.key, res.UserID, res.Score, star2, star3-1, res.Stars))
			}
			if i == 4 && res.Stars != 1 {
				if res.Stars == 3 || res.Score >= star2+sim.PippinTwoStarTolerance {
					violations = append(violations, fmt.Sprintf("%s %s: Pippin breached the 2* ceiling (score=%d >= star3=%d), got %d*", b.key, res.UserID, res.Score, star3, res.Stars))
				} else {
					deviations = append(deviations, fmt.Sprintf("%s: Pippin landed %d* just above the 2* threshold (score=%d vs star2=%d, %.1f%% of DirectPerfect)", b.key, res.Stars, res.Score, star2, res.RefRatio*100))
				}
			}
			if !sim.AIPlayerProfiles[i].AllowThreeStar && res.Stars == 3 {
				violations = append(violations, fmt.Sprintf("%s %s: earned 3* when AllowThreeStar=false", b.key, res.UserID))
			}
			if res.MaxStreak < 1 || res.MaxStreak > pearls+4 {
				violations = append(violations, fmt.Sprintf("%s %s: invalid MaxStreak=%d (pearls=%d)", b.key, res.UserID, res.MaxStreak, pearls))
			}
			if res.CleanPct < 0 || res.CleanPct > 100 {
				violations = append(violations, fmt.Sprintf("%s %s: invalid CleanPct=%d", b.key, res.UserID, res.CleanPct))
			}
			switch res.Stars {
			case 3:
				if res.Score < minThreeStar {
					minThreeStar = res.Score
				}
			case 2:
				if res.Score > maxTwoStar {
					maxTwoStar = res.Score
				}
				if res.Score < minTwoStar {
					minTwoStar = res.Score
				}
			case 1:
				if res.Score > maxOneStar {
					maxOneStar = res.Score
				}
			}
			if i < len(results)-1 && res.Score < minOther {
				minOther = res.Score
			}
		}

		if pippin.HintsUsed < 1 {
			violations = append(violations, fmt.Sprintf("%s: Pippin HintsUsed=%d (< 1)", b.key, pippin.HintsUsed))
		}
		if pippinScore >= minOther {
			violations = append(violations, fmt.Sprintf("%s: Pippin (%d) not strictly < minOther (%d)", b.key, pippinScore, minOther))
		}
		if minThreeStar < ^uint32(0) && maxTwoStar >= minThreeStar {
			violations = append(violations, fmt.Sprintf("%s: star-tier inversion max2* (%d) >= min3* (%d)", b.key, maxTwoStar, minThreeStar))
		}
		if minTwoStar < ^uint32(0) && maxOneStar >= minTwoStar {
			violations = append(violations, fmt.Sprintf("%s: star-tier inversion max1* (%d) >= min2* (%d)", b.key, maxOneStar, minTwoStar))
		}
		if b.key == "curated:0" || b.key == "curated:47" || b.key == fmt.Sprintf("event:christmas-%d:1", *eventYear) {
			fmt.Printf("\n  Sample Board %s (DirectPerfect=%d):\n", b.key, refScore)
			for i, res := range results {
				fmt.Printf("    #%-2d %-11s %d*  %6d pts (%.1f%%)  streak=%2d  clean=%3d%%  tray=%2d hint=%2d undo=%2d\n",
					i+1, sim.AIPlayerProfiles[i].DisplayName, res.Stars, res.Score, res.RefRatio*100, res.MaxStreak, res.CleanPct, res.TrayUses, res.HintsUsed, res.UndoUsed)
			}
			fmt.Println()
		}
		_ = bIdx
	}

	totalRuns := len(allRows)
	twoStarPct := float64(totalStars[2]) * 100.0 / float64(totalRuns)
	threeStarPct := float64(totalStars[3]) * 100.0 / float64(totalRuns)
	oneStarPct := float64(totalStars[1]) * 100.0 / float64(totalRuns)

	fmt.Printf("Simulated %d boards x %d AI players = %d playthroughs in %s\n", len(boards), len(sim.AIPlayerProfiles), totalRuns, time.Since(start).Round(time.Millisecond))
	fmt.Printf("Overall Star Mix: 3*=%d (%.1f%%) | 2*=%d (%.1f%%) | 1*=%d (%.1f%%)\n\n",
		totalStars[3], threeStarPct, totalStars[2], twoStarPct, totalStars[1], oneStarPct)
	fmt.Printf("%-13s %-12s %-18s %4s %4s %4s | %6s %6s %6s | %5s %5s %5s\n",
		"ID", "Handle", "Personality", "3*", "2*", "1*", "Min%", "Avg%", "Max%", "Tray", "Hint", "Undo")
	fmt.Println(strings.Repeat("-", 104))
	for i, p := range sim.AIPlayerProfiles {
		st := stats[i]
		n := float64(st.runs)
		fmt.Printf("%-13s %-12s %-18s %4d %4d %4d | %5.1f%% %5.1f%% %5.1f%% | %5.1f %5.1f %5.1f\n",
			p.UserID, p.DisplayName, p.Personality,
			st.stars[3], st.stars[2], st.stars[1],
			st.minRatio*100, (st.sumRatio/n)*100, st.maxRatio*100,
			float64(st.sumTrayUses)/n, float64(st.sumHints)/n, float64(st.sumUndos)/n,
		)
	}

	if twoStarPct < 50.0 {
		violations = append(violations, fmt.Sprintf("global 2-star share %.1f%% < 50%% majority", twoStarPct))
	}
	if threeStarPct > 22.0 {
		violations = append(violations, fmt.Sprintf("global 3-star share %.1f%% > 22%% ceiling", threeStarPct))
	}

	if len(deviations) > 0 {
		fmt.Fprintf(os.Stderr, "\nCalibration DEVIATIONS (%d, star-tier slips below the ceilings):\n", len(deviations))
		for _, d := range deviations {
			fmt.Fprintf(os.Stderr, "  ~ %s\n", d)
		}
	}
	if len(violations) > 0 {
		fmt.Fprintf(os.Stderr, "\nCalibration FAILED (%d violations):\n", len(violations))
		limit := len(violations)
		if limit > 25 {
			limit = 25
		}
		for _, v := range violations[:limit] {
			fmt.Fprintf(os.Stderr, "  - %s\n", v)
		}
		os.Exit(1)
	}

	// Write deterministic, idempotent, human-safe SQL seed
	const baseTimestampMs int64 = 1764652800000 // 2025-12-02T05:20:00Z / late 2026 anchor
	var sb strings.Builder
	sb.WriteString("-- Auto-generated by `pnpm lb:gen-ai` (sim/cmd/seed-ai-players)\n")
	sb.WriteString(fmt.Sprintf("-- %d AI Players x %d boards (220 Campaign + 24 Winter Advent %d) = %d authentic sim.Engine runs\n",
		len(sim.AIPlayerProfiles), len(boards), *eventYear, totalRuns))
	sb.WriteString(fmt.Sprintf("-- Overall Stars: 3*=%d (%.1f%%), 2*=%d (%.1f%%), 1*=%d (%.1f%%) | Safe for repeated remote D1 execution.\n\n",
		totalStars[3], threeStarPct, totalStars[2], twoStarPct, totalStars[1], oneStarPct))

	sb.WriteString("DELETE FROM scores WHERE user_id IN ('ai-player-06','ai-player-07','ai-player-08','ai-player-09','ai-player-10');\n")
	sb.WriteString("DELETE FROM users WHERE user_id IN ('ai-player-06','ai-player-07','ai-player-08','ai-player-09','ai-player-10');\n\n")

	for i, p := range sim.AIPlayerProfiles {
		ts := baseTimestampMs - int64((len(sim.AIPlayerProfiles)-i)*86_400_000)
		sb.WriteString(fmt.Sprintf(
			"INSERT OR REPLACE INTO users (user_id, display_name, avatar_color, last_submit_ms, created_at, updated_at) VALUES ('%s', '%s', '%s', 0, %d, %d);\n",
			sqlEscape(p.UserID), sqlEscape(p.DisplayName), sqlEscape(p.AvatarColor), ts, ts,
		))
	}
	sb.WriteString("\n")

	const batchSize = 50
	for startIdx := 0; startIdx < len(allRows); startIdx += batchSize {
		endIdx := startIdx + batchSize
		if endIdx > len(allRows) {
			endIdx = len(allRows)
		}
		sb.WriteString("INSERT OR REPLACE INTO scores (board_key, user_id, score, stars, max_streak, clean_pct, updated_at) VALUES\n")
		for idx := startIdx; idx < endIdx; idx++ {
			r := allRows[idx]
			bIdx := idx / len(sim.AIPlayerProfiles)
			aIdx := idx % len(sim.AIPlayerProfiles)
			ts := deterministicTimestamp(baseTimestampMs, bIdx, aIdx)
			sep := ","
			if idx == endIdx-1 {
				sep = ";"
			}
			sb.WriteString(fmt.Sprintf(
				"  ('%s', '%s', %d, %d, %d, %d, %d)%s\n",
				sqlEscape(r.BoardKey), sqlEscape(r.UserID), r.Score, r.Stars, r.MaxStreak, r.CleanPct, ts, sep,
			))
		}
	}

	if err := os.WriteFile(*outPath, []byte(sb.String()), 0644); err != nil {
		fmt.Fprintf(os.Stderr, "Failed writing %s: %v\n", *outPath, err)
		os.Exit(1)
	}
	fmt.Printf("\n✓ Wrote %d AI users and %d score rows -> %s\n", len(sim.AIPlayerProfiles), totalRuns, *outPath)
}
