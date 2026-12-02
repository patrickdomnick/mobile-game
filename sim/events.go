package sim

import "math"

const (
	// ChristmasEventDays is the canonical 24-day Advent calendar count (Dec 1..24).
	ChristmasEventDays = 24
)

// SeasonalEventDef describes an extensible seasonal event (e.g., Winter Advent in December,
// future Spring/Summer/Autumn events) backed by deterministic 3-star verified artworks.
type SeasonalEventDef struct {
	Index       int
	ID          string
	Name        string
	ShortName   string
	Subtitle    string
	Theme       int
	ActiveMonth int // 1..12 (12 = December)
	Artworks    []ArtworkDef
}

type adventDaySpec struct {
	name        string
	cols        int
	rows        int
	pearls      int
	colorCount  int
	difficulty  int
	noBlockers  bool
	maxHearts   int
	maxRainbows int
	maxHidden   int
	maxLocked   int
	archetype   uint8
	boardShape  uint8
}

// 24-Day Winter Advent progressive curve mirroring the normal campaign's gentle ramp,
// sculpted holiday breather boards, and gradual Special Pearl introductions:
//   Day 1: Warm-Up (No Blockers) -> Day 2: ♥ Intro -> Day 6: Sculpted Christmas Tree
//   Day 9: 🌈 Intro -> Day 10: Gift Box -> Day 12: Snowflake -> Day 13: ? Hidden Intro
//   Day 17: 🔒 Locked Intro -> Day 18: Yuletide Bell -> Day 21: Advent Wreath -> Day 24: Grand 8x8 Finale!
var christmasAdventLadder = [ChristmasEventDays]adventDaySpec{
	// Days 1-5: 5x5 Cozy Opening Week (Warm-Up -> ♥ Intro -> Gentle Interlocks)
	{name: "Advent Candle", cols: 5, rows: 5, pearls: 14, colorCount: 3, difficulty: 0, noBlockers: true, maxHearts: 0, maxRainbows: 0, maxHidden: 0, maxLocked: 0, archetype: HoopShapeStarburst},
	{name: "Gingerbread Heart", cols: 5, rows: 5, pearls: 16, colorCount: 3, difficulty: 0, noBlockers: true, maxHearts: 2, maxRainbows: 0, maxHidden: 0, maxLocked: 0, archetype: HoopShapeHeart},
	{name: "Holly Berry", cols: 5, rows: 5, pearls: 18, colorCount: 3, difficulty: 1, noBlockers: false, maxHearts: 2, maxRainbows: 0, maxHidden: 0, maxLocked: 0, archetype: HoopShapeBlossom},
	{name: "Tinsel Star", cols: 5, rows: 5, pearls: 20, colorCount: 4, difficulty: 2, noBlockers: false, maxHearts: 2, maxRainbows: 0, maxHidden: 0, maxLocked: 0, archetype: HoopShapeDiamond},
	{name: "Mistletoe Ring", cols: 5, rows: 5, pearls: 22, colorCount: 4, difficulty: 3, noBlockers: false, maxHearts: 2, maxRainbows: 0, maxHidden: 0, maxLocked: 0, archetype: HoopShapeRoseWindow},

	// Days 6-8: St. Nicholas Sculpted Tree -> 6x5 & 6x6 Ramp (Hearts)
	{name: "St. Nicholas Pine", cols: 6, rows: 6, pearls: 20, colorCount: 3, difficulty: 1, noBlockers: false, maxHearts: 2, maxRainbows: 0, maxHidden: 0, maxLocked: 0, archetype: HoopShapeStarburst, boardShape: BoardShapeTree6},
	{name: "Cinnamon Swirl", cols: 6, rows: 5, pearls: 23, colorCount: 4, difficulty: 2, noBlockers: false, maxHearts: 2, maxRainbows: 0, maxHidden: 0, maxLocked: 0, archetype: HoopShapeSpiral},
	{name: "Sleigh Bells", cols: 6, rows: 5, pearls: 26, colorCount: 4, difficulty: 3, noBlockers: false, maxHearts: 2, maxRainbows: 0, maxHidden: 0, maxLocked: 0, archetype: HoopShapeQuatrefoil},

	// Days 9-12: 🌈 Rainbow Intro -> Sculpted Gift Box -> 7x6 -> Sculpted Snowflake
	{name: "Northern Aurora", cols: 6, rows: 6, pearls: 22, colorCount: 3, difficulty: 1, noBlockers: false, maxHearts: 0, maxRainbows: 2, maxHidden: 0, maxLocked: 0, archetype: HoopShapeSunburst},
	{name: "Ribbon Gift Box", cols: 6, rows: 6, pearls: 28, colorCount: 4, difficulty: 3, noBlockers: false, maxHearts: 2, maxRainbows: 1, maxHidden: 0, maxLocked: 0, archetype: HoopShapeHexGrid, boardShape: BoardShapeGift6},
	{name: "Candy Cane Lace", cols: 7, rows: 6, pearls: 34, colorCount: 5, difficulty: 4, noBlockers: false, maxHearts: 2, maxRainbows: 1, maxHidden: 0, maxLocked: 0, archetype: HoopShapeButterfly},
	{name: "Frost Snowflake", cols: 7, rows: 7, pearls: 25, colorCount: 3, difficulty: 2, noBlockers: false, maxHearts: 2, maxRainbows: 1, maxHidden: 0, maxLocked: 0, archetype: HoopShapeDiamond, boardShape: BoardShapeSnowflake7},

	// Days 13-16: ? Hidden Intro -> 7x6 & 7x7 Holiday Mastery (Hearts + Rainbow + Hidden)
	{name: "Wrapped Presents", cols: 7, rows: 7, pearls: 28, colorCount: 4, difficulty: 1, noBlockers: false, maxHearts: 0, maxRainbows: 0, maxHidden: 4, maxLocked: 0, archetype: HoopShapeQuatrefoil},
	{name: "Fireside Glow", cols: 7, rows: 6, pearls: 38, colorCount: 5, difficulty: 5, noBlockers: false, maxHearts: 2, maxRainbows: 1, maxHidden: 2, maxLocked: 0, archetype: HoopShapeRoseWindow},
	{name: "Starlight Garland", cols: 7, rows: 7, pearls: 42, colorCount: 5, difficulty: 5, noBlockers: false, maxHearts: 2, maxRainbows: 1, maxHidden: 2, maxLocked: 0, archetype: HoopShapeStarburst},
	{name: "Winter Solstice", cols: 7, rows: 7, pearls: 46, colorCount: 6, difficulty: 6, noBlockers: false, maxHearts: 2, maxRainbows: 1, maxHidden: 3, maxLocked: 0, archetype: HoopShapeSpiral},

	// Days 17-20: 🔒 Locked Intro -> Sculpted Bell -> 8x6 & 8x7 Full Special Suite
	{name: "Nutcracker Vault", cols: 8, rows: 7, pearls: 28, colorCount: 3, difficulty: 1, noBlockers: false, maxHearts: 0, maxRainbows: 0, maxHidden: 0, maxLocked: 2, archetype: HoopShapeHexGrid},
	{name: "Yuletide Bell", cols: 8, rows: 8, pearls: 40, colorCount: 4, difficulty: 4, noBlockers: false, maxHearts: 2, maxRainbows: 1, maxHidden: 0, maxLocked: 1, archetype: HoopShapeHeart, boardShape: BoardShapeBell8},
	{name: "Golden Reindeer", cols: 8, rows: 6, pearls: 44, colorCount: 6, difficulty: 7, noBlockers: false, maxHearts: 3, maxRainbows: 1, maxHidden: 2, maxLocked: 1, archetype: HoopShapeButterfly},
	{name: "Silver Sleigh", cols: 8, rows: 7, pearls: 50, colorCount: 6, difficulty: 7, noBlockers: false, maxHearts: 3, maxRainbows: 1, maxHidden: 3, maxLocked: 2, archetype: HoopShapeQuatrefoil},

	// Days 21-24: 8x8 Grand Finale Week -> Sculpted Wreath -> Christmas Eve Bethlehem Star!
	{name: "Advent Wreath", cols: 8, rows: 8, pearls: 36, colorCount: 4, difficulty: 5, noBlockers: false, maxHearts: 3, maxRainbows: 1, maxHidden: 2, maxLocked: 1, archetype: HoopShapeRoseWindow, boardShape: BoardShapeWreath8},
	{name: "Midnight Carol", cols: 8, rows: 8, pearls: 54, colorCount: 6, difficulty: 8, noBlockers: false, maxHearts: 3, maxRainbows: 2, maxHidden: 3, maxLocked: 2, archetype: HoopShapeDiamond},
	{name: "Bethlehem Crown", cols: 8, rows: 8, pearls: 58, colorCount: 6, difficulty: 9, noBlockers: false, maxHearts: 3, maxRainbows: 2, maxHidden: 4, maxLocked: 2, archetype: HoopShapeSunburst},
	{name: "Christmas Eve Star", cols: 8, rows: 8, pearls: 62, colorCount: 6, difficulty: 11, noBlockers: false, maxHearts: 3, maxRainbows: 2, maxHidden: 4, maxLocked: 3, archetype: HoopShapeRoseWindow},
}

// Christmas pearl order: Holly Crimson, Evergreen Pine, Tinsel Gold, Glacier Ice, Snowflake Ivory, Sugarplum Berry
var christmasColorOrder = [NumColors]uint8{0, 1, 2, 3, 5, 4}

func buildChristmasAdventArtworks() []ArtworkDef {
	arts := make([]ArtworkDef, 0, ChristmasEventDays)
	pal := christmasColorOrder[:]
	for dayIdx, spec := range christmasAdventLadder {
		subPal := pal[:spec.colorCount]
		var st []StitchPoint
		if spec.boardShape != BoardShapeDefault {
			st = buildSculptedHoopFromBoard(spec.boardShape, spec.cols, spec.rows, subPal)
		}
		if len(st) == 0 {
			rot := -math.Pi/2 + float64(dayIdx%6)*0.16
			st = buildArchetypeStitches(spec.archetype, spec.pearls, subPal, rot, 0.052, dayIdx%2)
		}
		seed := uint32(0x12250000 + (dayIdx+1)*257 + 31)
		arts = append(arts, ArtworkDef{
			ID:          dayIdx + 1, // 1-based Advent day (1..24)
			Chapter:     0,          // Event index 0 (christmas)
			Theme:       ThemeChristmas,
			Name:        spec.name,
			Cols:        spec.cols,
			Rows:        spec.rows,
			Difficulty:  spec.difficulty,
			Seed:        seed,
			NoBlockers:  spec.noBlockers,
			MaxHearts:   spec.maxHearts,
			MaxRainbows: spec.maxRainbows,
			MaxHidden:   spec.maxHidden,
			MaxLocked:   spec.maxLocked,
			BoardShape:  spec.boardShape,
			Stitches:    st,
		})
	}
	return arts
}

// SeasonalEvents holds all registered seasonal events (extensible to future seasons/holidays).
var SeasonalEvents = []SeasonalEventDef{
	{
		Index:       0,
		ID:          "christmas",
		Name:        "Winter Advent",
		ShortName:   "Advent",
		Subtitle:    "24 festive patterns · Dec 1–24",
		Theme:       ThemeChristmas,
		ActiveMonth: 12,
		Artworks:    buildChristmasAdventArtworks(),
	},
}

// LoadEventLevel loads a built-in seasonal event level (eventIdx = 0 for Christmas, dayIdx = 0..23 for Days 1..24).
func (e *Engine) LoadEventLevel(eventIdx, dayIdx int) bool {
	if eventIdx < 0 || eventIdx >= len(SeasonalEvents) {
		return false
	}
	ev := SeasonalEvents[eventIdx]
	if dayIdx < 0 || dayIdx >= len(ev.Artworks) {
		return false
	}
	art := ev.Artworks[dayIdx]
	e.LevelIndex = dayIdx // 0-based day index (0..23)
	e.ChapterIndex = eventIdx
	e.Mode = 4 // Seasonal event mode
	e.LastSeed = art.Seed
	e.hasCustomLevel = true
	e.lastCustomArt = art
	e.loadArtwork(art)
	return true
}
