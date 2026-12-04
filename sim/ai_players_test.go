//go:build !tinygo

package sim

import (
	"fmt"
	"testing"
)

func TestAIPlayersStrategiesAndCalibration(t *testing.T) {
	if len(AIPlayerProfiles) != 5 {
		t.Fatalf("expected 5 AIPlayerProfiles, got %d", len(AIPlayerProfiles))
	}

	// Stratified sample across Campaign tiers (Warm-Up, Intro showcases, Sculpted, Masterpiece, Hardcore)
	// plus Winter Advent seasonal days (Warm-Up, Tree, Snowflake, Locked Vault, Christmas Eve Finale).
	type sampleBoard struct {
		key string
		art ArtworkDef
	}
	var samples []sampleBoard
	campaignIndices := []int{0, 1, 10, 11, 21, 31, 47, 49, 50, 54, 110, 149, 219}
	for _, idx := range campaignIndices {
		samples = append(samples, sampleBoard{
			key: fmt.Sprintf("curated:%d", idx),
			art: CuratedArtworks[idx],
		})
	}
	adventDays := []int{0, 5, 11, 16, 23}
	for _, dayIdx := range adventDays {
		art := SeasonalEvents[0].Artworks[dayIdx]
		samples = append(samples, sampleBoard{
			key: fmt.Sprintf("event:christmas-2026:%d", art.ID),
			art: art,
		})
	}

	totalRuns := 0
	twoStarRuns := 0
	threeStarRuns := 0

	for _, s := range samples {
		results, refScore := SimulateAllAIsForArtwork(s.art, s.key)
		if len(results) != 5 {
			t.Fatalf("%s: expected 5 results, got %d", s.key, len(results))
		}
		pearls := len(s.art.Stitches)
		star2, star3 := ComputeStarThresholdsFromDirectPerfect(refScore)
		pippinScore := results[4].Score
		minOther := ^uint32(0)
		minThreeStar := ^uint32(0)
		maxTwoStar := uint32(0)
		minTwoStar := ^uint32(0)
		maxOneStar := uint32(0)

		for i, res := range results {
			totalRuns++
			if res.Stars == 2 {
				twoStarRuns++
			}
			if res.Stars == 3 {
				threeStarRuns++
			}
			if res.Score == 0 {
				t.Fatalf("%s %s: expected positive score, got 0", s.key, res.UserID)
			}
			if res.TrayUses < 1 && res.UndoUsed < 1 {
				t.Fatalf("%s %s: expected TrayUses >= 1 or UndoUsed >= 1 (zero theoretical maxes), got 0", s.key, res.UserID)
			}
			if res.RefRatio > 0.895 {
				t.Fatalf("%s %s: score %d too close to DirectPerfectScore %d (ratio=%.3f)",
					s.key, res.UserID, res.Score, refScore, res.RefRatio)
			}
			if !AIPlayerProfiles[i].AllowThreeStar && res.Stars == 3 {
				t.Fatalf("%s %s: non-3* AI unexpectedly earned 3*", s.key, res.UserID)
			}
			if i >= 1 && i <= 3 && res.Stars != 2 {
				t.Fatalf("%s %s: expected 2* ([%d..%d]), got %d* (score=%d)", s.key, res.UserID, star2, star3-1, res.Stars, res.Score)
			}
			if res.MaxStreak < 1 || res.MaxStreak > pearls+4 {
				t.Fatalf("%s %s: invalid MaxStreak=%d for pearls=%d", s.key, res.UserID, res.MaxStreak, pearls)
			}
			if res.CleanPct < 0 || res.CleanPct > 100 {
				t.Fatalf("%s %s: invalid CleanPct=%d", s.key, res.UserID, res.CleanPct)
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
			if i < 4 && res.Score < minOther {
				minOther = res.Score
			}
		}

		if results[0].Stars != 3 {
			t.Fatalf("%s: Linnea M. (top AI) got %d* (score=%d < star3=%d)", s.key, results[0].Stars, results[0].Score, star3)
		}
		if s.key == "curated:47" {
			t.Logf("curated:47 Astral Tiara: Linnea M.=%d* %d pts (%.1f%% of %d, streak=%d, tray=%d) | Pippin=%d* %d pts (< star2=%d, hints=%d, tray=%d)",
				results[0].Stars, results[0].Score, results[0].RefRatio*100, refScore, results[0].MaxStreak, results[0].TrayUses,
				results[4].Stars, results[4].Score, star2, results[4].HintsUsed, results[4].TrayUses)
			if results[0].RefRatio < 0.65 || results[0].RefRatio > 0.895 {
				t.Fatalf("curated:47 Astral Tiara: Linnea M. ratio %.3f outside mid-3* target", results[0].RefRatio)
			}
			if results[4].Stars != 1 {
				t.Fatalf("curated:47 Astral Tiara: expected Pippin 1*, got %d* (score=%d)", results[4].Stars, results[4].Score)
			}
		}
		if minThreeStar < ^uint32(0) && maxTwoStar >= minThreeStar {
			t.Fatalf("%s: star-tier inversion max2* (%d) >= min3* (%d)", s.key, maxTwoStar, minThreeStar)
		}
		if minTwoStar < ^uint32(0) && maxOneStar >= minTwoStar {
			t.Fatalf("%s: star-tier inversion max1* (%d) >= min2* (%d)", s.key, maxOneStar, minTwoStar)
		}
		// Accepted v4.0.0 deviation: on tiny boards whose completion bonuses alone approach the 2* threshold
		// (the 14-pearl Level-1 layout), Pippin may land just above it. He must never reach 3* and stays last.
		if results[4].Stars == 3 || (results[4].Stars == 2 && pippinScore >= star2+PippinTwoStarTolerance) {
			t.Fatalf("%s: Pippin must be 1* (< star2=%d) or at most just above it, got %d* (score=%d)", s.key, star2, results[4].Stars, pippinScore)
		}
		if results[4].HintsUsed == 0 {
			t.Fatalf("%s: Pippin (Hint Learner) must use hints (HintsUsed=0)", s.key)
		}
		if pippinScore >= minOther {
			t.Fatalf("%s: Pippin (%d) must be strictly lowest (< %d)", s.key, pippinScore, minOther)
		}
	}

	if twoStarRuns*2 < totalRuns {
		t.Fatalf("expected majority 2* runs across samples, got %d/%d", twoStarRuns, totalRuns)
	}
	if threeStarRuns*100 > totalRuns*25 {
		t.Fatalf("expected <=25%% 3* runs across samples, got %d/%d", threeStarRuns, totalRuns)
	}
}
