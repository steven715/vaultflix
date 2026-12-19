package repository

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
)

// The Hero's system pick is one Video a day: reloading the page that day must
// keep it, and the next day brings another.
func TestRecommendationRepository_PickForDay_FixedPerUserAndDay(t *testing.T) {
	ctx := context.Background()
	pool := openTestPool(t)
	repo, sources := NewVideoRepository(pool), NewMediaSourceRepository(pool)
	recs := NewRecommendationRepository(pool)
	for range 4 {
		seedFullVideo(t, repo, sources, nil)
	}

	user := uuid.NewString()
	day := time.Date(2026, 12, 19, 0, 0, 0, 0, time.UTC)
	first, err := recs.PickForDay(ctx, user, day)
	if err != nil {
		t.Fatalf("PickForDay: %v", err)
	}
	for range 3 {
		again, err := recs.PickForDay(ctx, user, day)
		if err != nil {
			t.Fatalf("PickForDay again: %v", err)
		}
		if again.ID != first.ID {
			t.Fatalf("same user and day picked %s, then %s", first.ID, again.ID)
		}
	}

	// With at least 4 Videos, ten more days all picking the same one would
	// mean the day is not part of the pick (chance otherwise: (1/4)^10).
	for d := 1; d <= 10; d++ {
		other, err := recs.PickForDay(ctx, user, day.AddDate(0, 0, d))
		if err != nil {
			t.Fatalf("PickForDay day +%d: %v", d, err)
		}
		if other.ID != first.ID {
			return
		}
	}
	t.Error("the pick never changed across 10 days")
}
