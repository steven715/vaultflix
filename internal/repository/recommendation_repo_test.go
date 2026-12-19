package repository

import (
	"context"
	"reflect"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/steven/vaultflix/internal/model"
)

func videoIDs(vs []model.Video) []string {
	ids := make([]string, len(vs))
	for i, v := range vs {
		ids[i] = v.ID
	}
	return ids
}

// A Fallback Recommendation is the Daily Recommendation of one day: reloading
// the page that day must not reshuffle it, and the next day brings another.
func TestRecommendationRepository_ListFallback_FixedPerUserAndDay(t *testing.T) {
	ctx := context.Background()
	pool := openTestPool(t)
	repo, sources := NewVideoRepository(pool), NewMediaSourceRepository(pool)
	recs := NewRecommendationRepository(pool)
	for range 4 {
		seedFullVideo(t, repo, sources, nil)
	}

	user := uuid.NewString()
	day := time.Date(2026, 12, 19, 0, 0, 0, 0, time.UTC)
	first, err := recs.ListFallback(ctx, user, day, 100000)
	if err != nil {
		t.Fatalf("ListFallback: %v", err)
	}
	again, err := recs.ListFallback(ctx, user, day, 100000)
	if err != nil {
		t.Fatalf("ListFallback again: %v", err)
	}
	if !reflect.DeepEqual(videoIDs(first), videoIDs(again)) {
		t.Fatalf("same user and day gave different orders:\n%v\n%v", videoIDs(first), videoIDs(again))
	}

	// With at least 4 Videos, ten more days all repeating the order would
	// mean the day is not part of it (chance otherwise: (1/24)^10).
	for d := 1; d <= 10; d++ {
		other, err := recs.ListFallback(ctx, user, day.AddDate(0, 0, d), 100000)
		if err != nil {
			t.Fatalf("ListFallback day +%d: %v", d, err)
		}
		if !reflect.DeepEqual(videoIDs(first), videoIDs(other)) {
			return
		}
	}
	t.Error("the Fallback order never changed across 10 days")
}

// A smaller limit is a prefix of the full list, so the Hero (first item) is
// the same whichever page asks and with what fallback_count.
func TestRecommendationRepository_ListFallback_LimitIsAPrefix(t *testing.T) {
	ctx := context.Background()
	pool := openTestPool(t)
	repo, sources := NewVideoRepository(pool), NewMediaSourceRepository(pool)
	recs := NewRecommendationRepository(pool)
	for range 3 {
		seedFullVideo(t, repo, sources, nil)
	}

	user, day := uuid.NewString(), time.Date(2026, 12, 19, 0, 0, 0, 0, time.UTC)
	all, err := recs.ListFallback(ctx, user, day, 100000)
	if err != nil {
		t.Fatalf("ListFallback: %v", err)
	}
	two, err := recs.ListFallback(ctx, user, day, 2)
	if err != nil {
		t.Fatalf("ListFallback limit 2: %v", err)
	}
	if !reflect.DeepEqual(videoIDs(two), videoIDs(all)[:2]) {
		t.Errorf("limit 2 = %v, want prefix of %v", videoIDs(two), videoIDs(all)[:2])
	}
}
